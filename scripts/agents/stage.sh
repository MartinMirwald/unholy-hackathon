#!/usr/bin/env bash
# Runs one role of the agent pipeline inside a worktree. pipeline.sh calls it, usually in an Orca tab.
# Usage: stage.sh <pm|build|ee|review|fix> <worktree> <run-dir relative to worktree> <base-ref> <round>
# Writes <run-dir>/<output>.md, logs/<stage>.log and <stage>.exit (the exit code) so the pipeline can tell it finished.
set -uo pipefail

STAGE=$1 WT=$2 RUN=$3 BASE=$4 ROUND=${5:-1}
HERE=$(cd "$(dirname "$0")" && pwd)
REVIEWER=${REVIEWER:-codex}
cd "$WT" || exit 1
mkdir -p "$RUN/logs"

READ_ONLY_TOOLS=(Read Grep Glob "Bash(git diff *)" "Bash(git log *)" "Bash(git show *)" "Bash(npm test *)" "Bash(npm test)" "Bash(node -e *)")
WRITE_TOOLS=(Read Grep Glob Edit Write "Bash(npm test *)" "Bash(npm test)" "Bash(npm run check)" "Bash(node *)" "Bash(git diff *)" "Bash(git status *)" "Bash(git status)")

DIFF="git diff $BASE (the engineer's work is committed on this branch on top of $BASE)"
REVIEWS="$RUN/review-ee-r$ROUND.md and $RUN/review-code-r$ROUND.md"

case $STAGE in
  pm)     AGENT=pm;                  OUT=spec.md;                 TOOLS=("${READ_ONLY_TOOLS[@]}")
          ASK="Write the spec for the task in $RUN/task.md." ;;
  build)  AGENT=swe;                 OUT=build.md;                TOOLS=("${WRITE_TOOLS[@]}")
          ASK="Build mode. Implement the spec in $RUN/spec.md." ;;
  ee)     AGENT=electrical-engineer; OUT=review-ee-r$ROUND.md;    TOOLS=("${READ_ONLY_TOOLS[@]}")
          ASK="Review round $ROUND. Spec: $RUN/spec.md. Engineer's report: $RUN/build.md$( [ "$ROUND" -gt 1 ] && echo " and $RUN/fix-r$((ROUND-1)).md"). Diff: $DIFF." ;;
  review) AGENT=reviewer;            OUT=review-code-r$ROUND.md;  TOOLS=("${READ_ONLY_TOOLS[@]}")
          ASK="Review round $ROUND. Spec: $RUN/spec.md. Engineer's report: $RUN/build.md$( [ "$ROUND" -gt 1 ] && echo " and $RUN/fix-r$((ROUND-1)).md"). Diff: $DIFF." ;;
  fix)    AGENT=swe;                 OUT=fix-r$ROUND.md;          TOOLS=("${WRITE_TOOLS[@]}")
          ASK="Fix mode. Spec: $RUN/spec.md. Your build report: $RUN/build.md. Reviews: $REVIEWS. Test gate log: $RUN/logs/gate-build.log." ;;
  *) echo "unknown stage $STAGE" >&2; exit 2 ;;
esac

PROMPT="Read .agents/worker.md before anything else.
Goal: $(head -n 1 "$RUN/task.md")
Run folder: $RUN
$ASK
Your final message is saved verbatim to $RUN/$OUT."

LOG="$RUN/logs/$STAGE-r$ROUND.log"
STATUS="$RUN/$STAGE-r$ROUND.exit"
rm -f "$STATUS"
printf '\033]0;%s\007' "$STAGE"
echo "▶ $STAGE (round $ROUND) as $AGENT in $WT"

if [ "$STAGE" = review ] && [ "$REVIEWER" = codex ]; then
  ROLE=$(awk 'f>=2{print} /^---$/{f++}' .claude/agents/reviewer.md)
  echo "  on Codex"
  codex exec -C "$WT" --sandbox read-only -c approval_policy="never" --skip-git-repo-check -o "$RUN/$OUT" "$ROLE

$PROMPT" 2>&1 | tee "$LOG"
  CODE=${PIPESTATUS[0]}
  [ -s "$RUN/$OUT" ] || CODE=1
else
  printf '%s' "$PROMPT" | claude -p --agent "$AGENT" \
      --output-format stream-json --verbose \
      --permission-mode acceptEdits \
      --disallowedTools Agent Task Skill WebFetch WebSearch \
      --allowedTools "${TOOLS[@]}" \
      2>>"$LOG" | tee -a "$LOG" | node "$HERE/stream.mjs" "$RUN/$OUT"
  PS=("${PIPESTATUS[@]}")
  CODE=${PS[1]}
  [ "${PS[3]}" = 0 ] || CODE=1
fi

echo "$CODE" > "$STATUS"
[ "$CODE" = 0 ] && echo "✓ $STAGE done → $RUN/$OUT" || echo "✗ $STAGE failed ($CODE), see $LOG"
exit "$CODE"
