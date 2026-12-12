# What this branch changes

Base: `main` at `661b15b`. Merged in, with the `package.json` conflicts resolved: `yujie/checklist-pipeline`, `claude/add-ci`, `claude/add-browser-test`. All earlier tests still pass.

## Merge order for the team

1. One person merges this branch into `main`. Everyone else rebases on it before the next push.
2. Run `npm ci && npm run check && npm test && npm run test:e2e && npm run evaluate`.
3. Run the checks in `docs/VERIFY_WITH_KEY.md` once with an API key.

## New

| Area | Change | Files |
|---|---|---|
| Cross-check | Statements carry a basis (measured, document, stated, estimate) and can revise earlier ones. Superseded answers stay visible. Agreement between photo and conversation raises confidence. "Not sure" keeps a person in the loop. Conflicts list one option per source | `public/visit.mjs` |
| Photo reading | New step that reads a photo in fixed codes (fuses, board, meter, reading, roof covering, obstacles, half-timbering, heating, hot water, wallbox) and suggests one of all upload slots. This is what spots the old cabinet and the asbestos roof on an uploaded photo | `server.mjs`, `public/photo-review.mjs` |
| Offline extractor | Own module. Meter numbers spelled out digit by digit, timeline revisions, measured distance and passage, roof pitch with its basis, § 14a module, meter merging and change, scaffolding, listed building, existing PV, solar thermal, date of birth, consultant detection, photo mentions | `public/transcript-rules.mjs` |
| Answer keys | All three Reonic transcripts with photo picks, 58 answers and 21 flag checks, each with its reason. The key for transcript 1's timeline is now "In 4-6 months" (segment 294 replaces segment 12) | `public/visit.mjs` |
| Flags | Photos mentioned but not uploaded, narrow access, close neighbours, existing systems, roof obstacles, year of construction on the asbestos flag, heritage from the monument register | `public/visit.mjs` |
| Checklist page | Filters with counts, notes, one-tap conflict options, "Confirm answer", "Use the evidence", "updated" markers, add a photo from an item, export JSON, other checklists | `public/app.mjs`, `public/style.css` |
| Photos page | Upload slots board, batch import, reading chips, slot suggestions | `public/app.mjs` |
| Visit page | Pipeline panel with the four steps, one-click test visits 1 to 3, address check | `public/app.mjs` |
| More sources | Email or message as a source; Bavarian monument register | `public/app.mjs`, `opendata.mjs` |
| Any checklist | `flattenChecklist`, `conditionalAction`, import, a second sample checklist | `public/visit.mjs`, `examples/` |
| Export | Output format from the brief: value, status, confidence, evidence, note, flags | `exportChecklist` in `public/visit.mjs` |
| Langfuse | One session per visit, step tags, evaluation trace with accuracy scores | `langfuse.mjs` |
| Tests | 55 unit and integration tests, 5 browser tests, a local stand-in for the OpenAI API that validates every schema | `tests/`, `e2e/` |

## Behaviour that changed on purpose

1. **Transcript 1, tile type**: was "conflict" (homeowner's guess against the consultant), is now "filled" with the guess marked superseded. The test was updated.
2. **Date of birth**: was never extracted, is now prefilled with status "needs human". Say so if the team prefers the old rule; it is one condition in `review` and one sentence in the transcript prompt.
3. **Photo facts with a vision key**: the strict check still returns no technical values. The new reading step does, capped at 85 % confidence.
4. **"Add photo" in the hero** is now "Take photo" (camera) and "Import photos" (many files).
5. **Hot water**: "we just have a small heater" counts as the whole story, so a tank photo is a conflict, as in the brief's example.
