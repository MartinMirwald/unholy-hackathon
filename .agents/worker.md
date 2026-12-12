# Rules for every role in the agent pipeline

You are one role in a fixed pipeline that `scripts/agents/pipeline.sh` runs. The pipeline, not you, starts the next role, runs the tests that gate each step, and makes the commits. These rules hold for every role. Your kickoff overrides one only when it says so in so many words.

## Language

Write everything in English: your output, code, comments, test names, commit-ready text. German appears only as quoted domain terms or test inputs the app must parse (for example "Hauptsicherung" or "drei mal fünfunddreißig Ampere"), each with an English gloss the first time.

## Handoffs are files

- Every run has a folder `.agents/runs/<slug>/`. Your kickoff names it.
- Read the files your kickoff lists before anything else. They are your whole context. Do not ask for more.
- Your final message is your output. The pipeline saves it verbatim to the file your kickoff names. Write it as Markdown for the next role, not as a chat reply.
- Lead your output with the goal in one sentence, then the content. Point to files as `path:line`, never paste large blocks.

## Scope

- Stay in your role. The PM does not write code. Reviewers do not edit files. The engineer does not rewrite the spec.
- Do not start subagents, workflows or other agents. Do not invoke `/poteto-mode` or other playbook skills: this pipeline already is the playbook.
- Never commit, push, open a PR, switch branches, or touch `.env`. Never run anything that costs money: no `--model` flag, no real API calls. Offline `npm run evaluate` is free and allowed.
- Never ask a question. Make the choice you can undo, and say what you chose and why.

## Evidence

- Label every claim: `measured` (you ran it), `read` (you saw it in a file), or `guess`.
- No invented numbers. A German grid rule you are not sure of is a `guess`, and says what to check.

## Review findings

Reviewers write each finding on one line:

`- [blocker|major|minor] path:line: what is wrong. Fix: what to do.`

`blocker` means wrong behavior a user or installer would hit, or an electrical-safety problem. `major` means a gap against the spec's acceptance criteria. `minor` is everything else. The last line of a review is exactly `VERDICT: PASS` (no blocker or major) or `VERDICT: CHANGES`.
