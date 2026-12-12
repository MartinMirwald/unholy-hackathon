# Role agents pipeline

One command turns a one-line task into a reviewed change on a local branch, with four agents that each own one role:

```
PM (spec + acceptance criteria)
  → SWE (tests + code, in a new Orca worktree)
  → electrical engineer ‖ code reviewer (Codex)     run in parallel
  → SWE fixes the findings
  → tests gate the result
```

```bash
scripts/agents/pipeline.sh "Parse a spoken main fuse rating like 'drei mal fünfunddreißig Ampere' into 3 × 35 A"
```

Write the task in English; the pipeline refuses Chinese input, and every role writes English. Run it from the main clone. It branches `agents/<slug>` off your current branch, opens each role in its own Orca tab, and never pushes.

## Files

| Path | What it is |
|---|---|
| `.agents/worker.md` | Rules every role follows: handoffs are files, stay in role, no commits or pushes, evidence labels, finding format, `VERDICT:` line. |
| `.claude/agents/pm.md` | Writes `spec.md`: goal, context, behavior table, acceptance criteria, electrical questions. Read-only. |
| `.claude/agents/swe.md` | Build mode writes tests and code; fix mode answers each finding. |
| `.claude/agents/electrical-engineer.md` | Domain review: OBIS registers, HAK and fuses, cabinets, VDE-AR-N 4100 and TAB, installer safety. Read-only. |
| `.claude/agents/reviewer.md` | Independent code review. Runs on Codex (`REVIEWER=claude` to switch). Read-only. |
| `scripts/agents/pipeline.sh` | The playbook as code: worktree, stages, test gates, commits, verdicts. |
| `scripts/agents/stage.sh` | Runs one role headless (`claude -p --agent` or `codex exec`) and writes its output file. |
| `scripts/agents/stream.mjs` | Shows a role's tool calls live in its tab and saves its final message. |

## A run's folder

Everything a run produces lives in the worktree at `.agents/runs/<slug>/` and is never committed:

`task.md` → `spec.md` → `build.md` → `review-ee-r1.md` + `review-code-r1.md` → `fix-r1.md`, plus `trail.tsv` (one line per step with its result), `logs/` (each role's raw log and each test gate), and `<stage>-r<n>.exit` (each role's exit code).

## Options

| Env / flag | Default | Effect |
|---|---|---|
| `--slug` | from the task | Names the branch and run folder. Rerun with the same slug to resume; finished stages are skipped. |
| `--base` | current branch | Branch the worktree starts from. |
| `ROUNDS` | `1` | Review and fix rounds. Stops early when both reviewers pass and tests pass. |
| `REVIEWER` | `codex` | `claude` runs the code reviewer on Claude instead. |
| `ORCA` | `1` | `0` runs every stage inline in your terminal, without Orca. |
| `STAGE_TIMEOUT` | `1800` | Seconds before a stage counts as failed. |

## Design, borrowed from pstack

- Thin role files plus one shared rule file (`worker.md`), like pstack's agents that all read `poteto-mode/SKILL.md` and `worker.md`.
- Briefs open with the goal and point to files instead of pasting context.
- The pipeline runs the tests itself; a role saying "tests pass" is not the gate.
- Review comes from agents that did not write the code, and one of them is another model family.
- `trail.tsv` is the decision trail, like pstack's `show-me-your-work`.
