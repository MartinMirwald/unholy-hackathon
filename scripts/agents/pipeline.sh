#!/usr/bin/env bash
# PM → engineer → (electrical engineer ‖ code reviewer) → engineer fixes, in a fresh Orca worktree.
# Usage: scripts/agents/pipeline.sh [--slug name] [--base ref] "task in one line"
# Env: REVIEWER=codex|claude (default codex) · ROUNDS=1 (review/fix rounds) · ORCA=1 (0 runs stages inline)
#      STAGE_TIMEOUT=1800 seconds per stage
# Rerunning with the same --slug resumes: finished stages are skipped.
# Nothing is pushed. Commits stay on the local branch agents/<slug>.
set -euo pipefail

HERE=${PIPELINE_HOME:-$(cd "$(dirname "$0")" && pwd)}
# Run from a private copy, so editing these scripts mid-run cannot break a live run.
if [ -z "${PIPELINE_COPY:-}" ]; then
  COPY=$(mktemp -d "${TMPDIR:-/tmp}/agents-pipeline.XXXXXX")
  cp "$HERE"/pipeline.sh "$HERE"/stage.sh "$HERE"/stream.mjs "$COPY"/
  PIPELINE_COPY=$COPY PIPELINE_HOME=$HERE exec bash "$COPY/pipeline.sh" "$@"
fi
REPO=$(git -C "$HERE" rev-parse --show-toplevel)
HERE=$PIPELINE_COPY
BASE=$(git -C "$REPO" rev-parse --abbrev-ref HEAD)
SLUG=""
while [ $# -gt 0 ]; do
  case $1 in
    --slug) SLUG=$2; shift 2 ;;
    --base) BASE=$2; shift 2 ;;
    -h|--help) sed -n 2,7p "$0"; exit 0 ;;
    *) break ;;
  esac
done
TASK=${1:?usage: pipeline.sh [--slug name] [--base ref] \"task\"}
if printf '%s' "$TASK" | perl -CSD -ne 'exit 1 if /\p{Han}/'; then :; else echo "Write the task in English: every pipeline file, branch and commit is English." >&2; exit 2; fi
[ -n "$SLUG" ] || SLUG=$(printf '%s' "$TASK" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | cut -c1-40 | sed 's/^-//;s/-$//')
ROUNDS=${ROUNDS:-1} ORCA=${ORCA:-1} STAGE_TIMEOUT=${STAGE_TIMEOUT:-1800}
export REVIEWER=${REVIEWER:-codex}
BRANCH=agents/$SLUG
RUN=.agents/runs/$SLUG

say() { printf '\n\033[1m[%s] %s\033[0m\n' "$(date +%H:%M:%S)" "$*"; }

# 1. Worktree: reuse the one on agents/<slug>, else create it through Orca (falls back to git).
find_worktree() { git -C "$REPO" worktree list --porcelain | awk -v b="refs/heads/$BRANCH" '/^worktree /{p=substr($0, 10)} $0=="branch "b{print p}'; }
WT=$(find_worktree)
if [ -z "$WT" ]; then
  say "Creating worktree $BRANCH from $BASE"
  if [ "$ORCA" = 1 ]; then
    orca worktree create --name "agents-$SLUG" --repo "path:$REPO" --base-branch "$BASE" --branch "$BRANCH" \
      --setup skip --no-parent --comment "agent pipeline: $TASK" --json > /dev/null || true
    WT=$(find_worktree)
  fi
  if [ -z "$WT" ]; then
    WT="$(dirname "$REPO")/agents-$SLUG"
    git -C "$REPO" worktree add -b "$BRANCH" "$WT" "$BASE"
  fi
fi
BASE_SHA=$(git -C "$WT" merge-base HEAD "$BASE")
say "Worktree $WT (branch $BRANCH, base $BASE @ ${BASE_SHA:0:7})"

# 2. Give the worktree the role files and dependencies. These stay uncommitted.
mkdir -p "$WT/.claude/agents" "$WT/$RUN/logs"
cp "$REPO/.agents/worker.md" "$WT/.agents/worker.md"
cp "$REPO"/.claude/agents/*.md "$WT/.claude/agents/"
[ -e "$WT/node_modules" ] || ln -s "$REPO/node_modules" "$WT/node_modules"
[ -s "$WT/$RUN/task.md" ] || printf '%s\n' "$TASK" > "$WT/$RUN/task.md"
TRAIL="$WT/$RUN/trail.tsv"
[ -s "$TRAIL" ] || printf 'time\tstep\tresult\tnote\n' > "$TRAIL"
trail() { printf '%s\t%s\t%s\t%s\n' "$(date +%FT%T)" "$1" "$2" "${3:-}" >> "$TRAIL"; }

# 3. Run stages. Each gets its own Orca tab; we wait for its .exit file.
start_stage() { # stage round
  local status="$WT/$RUN/$1-r$2.exit"
  if [ "$(cat "$status" 2>/dev/null)" = 0 ]; then echo "  $1 r$2 already done, skipping"; return; fi
  rm -f "$status"
  local cmd="bash '$HERE/stage.sh' $1 '$WT' '$RUN' $BASE_SHA $2"
  if [ "$ORCA" = 1 ]; then
    orca terminal create --worktree "path:$WT" --title "$1 r$2" --command "$cmd" --json >/dev/null
    echo "  $1 r$2 started in an Orca tab"
  else
    bash -c "$cmd" || true
  fi
}
wait_stage() { # stage round
  local status="$WT/$RUN/$1-r$2.exit" waited=0
  until [ -s "$status" ]; do
    sleep 5; waited=$((waited + 5))
    if [ "$waited" -ge "$STAGE_TIMEOUT" ]; then echo 124 > "$status"; break; fi
  done
  local code; code=$(cat "$status")
  trail "$1 r$2" "exit $code"
  [ "$code" = 0 ] || { say "✗ $1 failed (exit $code). Log: $WT/$RUN/logs/$1-r$2.log"; exit 1; }
}
run_stage() { start_stage "$1" "$2"; wait_stage "$1" "$2"; }

gate() { # name
  if (cd "$WT" && npm run check && npm test) > "$WT/$RUN/logs/gate-$1.log" 2>&1; then
    trail "gate $1" pass "$(grep -E '^(ℹ|#) (pass|fail) ' "$WT/$RUN/logs/gate-$1.log" | tr '\n' ' ')"; return 0
  fi
  trail "gate $1" fail "see logs/gate-$1.log"; return 1
}
commit() { # message
  git -C "$WT" add -A -- . ':(exclude).agents' ':(exclude).claude' ':(exclude)node_modules'
  if git -C "$WT" diff --cached --quiet; then trail "commit" skip "no changes"; return; fi
  git -C "$WT" commit -q -m "$1"
  trail "commit" "$(git -C "$WT" rev-parse --short HEAD)" "$1"
}
verdict() { grep -Eo 'VERDICT: *(PASS|CHANGES)' "$WT/$RUN/$1" | tail -n 1 | sed 's/VERDICT: *//'; }

say "PM writes the spec";               run_stage pm 1
say "Engineer builds it";               run_stage build 1
gate build && say "Tests pass after build" || say "Tests fail after build; reviewers and the fix round will see it"
commit "agents($SLUG): build"

for ROUND in $(seq 1 "$ROUNDS"); do
  say "Round $ROUND: electrical engineer and code reviewer ($REVIEWER) review in parallel"
  start_stage ee "$ROUND"; start_stage review "$ROUND"
  wait_stage ee "$ROUND";  wait_stage review "$ROUND"
  EE=$(verdict "review-ee-r$ROUND.md"); CR=$(verdict "review-code-r$ROUND.md")
  trail "verdicts r$ROUND" "ee=${EE:-none} code=${CR:-none}"
  say "Verdicts: electrical ${EE:-none}, code ${CR:-none}"
  if [ "$EE" = PASS ] && [ "$CR" = PASS ] && gate "r$ROUND"; then say "Both reviewers pass"; break; fi
  say "Engineer fixes the findings";    run_stage fix "$ROUND"
  commit "agents($SLUG): fix review round $ROUND"
done

if gate final; then RESULT=pass; else RESULT=fail; fi
trail "done" "$RESULT"
say "Done: tests $RESULT"
cat <<EOF
  Worktree : $WT
  Branch   : $BRANCH (local only, not pushed)
  Handoffs : $WT/$RUN/{task,spec,build,review-ee-r*,review-code-r*,fix-r*}.md
  Trail    : $TRAIL
  Diff     : git -C "$WT" diff $BASE_SHA
EOF
[ "$RESULT" = pass ]
