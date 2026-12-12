# What this branch changes

Base: `main` at `661b15b`. Merged in: `yujie/checklist-pipeline`, `claude/add-ci`, `claude/add-browser-test`, `yujie/field-atlas` (PR #4) with its seven conflicts resolved, and `deyan/site-visit-copilot` at `89cdb12` (Field Atlas without the screen-help feature). 103 unit tests and 14 browser tests pass.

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
| Tests | 103 unit and integration tests, 14 browser tests, a local stand-in for the OpenAI API that validates every schema | `tests/`, `e2e/` |

## Behaviour that changed on purpose

1. **Transcript 1, tile type**: was "conflict" (homeowner's guess against the consultant), is now "filled" with the guess marked superseded. The test was updated.
2. **Date of birth**: was never extracted, is now prefilled with status "needs human". Say so if the team prefers the old rule; it is one condition in `review` and one sentence in the transcript prompt.
3. **Photo facts with a vision key**: the strict check still returns no technical values. The new reading step does, capped at 85 % confidence.
4. **"Add photo" in the hero** is now "Take photo" (camera) and "Import photos" (many files).
5. **Hot water**: "we just have a small heater" counts as the whole story, so a tank photo is a conflict, as in the brief's example.

## Independent review, 12 December

Four reviewer agents that had not seen the code being written looked at challenge fit, product, code and open data. All 48 photos were also checked at full size against the labels. What changed:

| Finding | Fix |
|---|---|
| 10 photo labels wrong or incomplete (a plastic cabinet labelled wooden, two "too dark" labels on readable photos, a tank, PV modules and collectors not labelled) | Labels corrected. Test visit 3 uses photo 30 for the cabinet. Breakers plus a rotating-disc meter now answers "Not sure" |
| A model reading of a photo outranked a measured statement and filled answers from photos nobody accepted | Model readings rank like speech; a photo whose slot check is not accepted can hint, never fill |
| A conflict exported its weakest value | A conflict exports no value, only the candidates with their sources |
| A weak hint ticked a checkbox next to a firm answer; a slot the model only suggested counted as filled | Weak hints are named in the note and a person decides; suggested slots do not count |
| A conflict on the controlling item still opened conditional items | A conflict selects nothing |
| A correction on a question asked in the PV and the heat pump block reached one copy | It reaches both |
| The corrugated roof photo raised the asbestos flag while "Tile type" stayed filled at 98 % | The tile answer goes back to a person, with the photo as evidence |
| Photo quality boxes were ticked and marked filled | Pre-ticked, status "needs human": they are the consultant's own statement |
| Local rules took answers from the neighbour's house, from "if we had", from "would be nice, but", and misread "don't want", "isn't", "not in 2-3 months" | Sentence guards and negation handling, 3 new tests with the reviewers' sentences |
| Transcript 3: lowest passage 198 cm, the beam was measured at 185 | A separately measured low point replaces the door height |
| Asbestos only from photos | "Eternit", "fibre cement", "corrugated" said out loud raise the flag |
| OpenAI errors became one generic message, no retry, no log; default model deprecated | Retries, causes named, log line, model fallback list, model shown at startup |
| Service worker served old app code | Network first, cache as the offline copy |
| Monument register: "no entry" became a confident "No"; a street without house number could match; the flag named the ensemble instead of the building; no attribution | No entry prefills nothing; a house number is required; the listed building is named; an ensemble is worded as "may need a permit"; attribution shown |
| Evidence and confidence only visible after opening a row | Source and confidence on every collapsed row, a Conflicts tab, an email that contradicts an answer opens the conflict |
| Spatial survey first in the navigation and in the hero | Checklist workspace first; the spatial workspace is the last navigation item |
| "More sources" was one source | OpenStreetMap building outlines give the distance to the neighbouring building as a low-ranked hint |

Not fixed, by choice or for time: a not-applicable status, per-part photo slots in the export, German text in the handover values, the `/api/*` passphrase lock in production, a pitch deck, business numbers (method in `docs/DEMO.md`, numbers need one timed manual fill).

## Second review round, 12 December

Two fresh reviewers checked the fixes with their own inputs and walked the video script click by click.

| Finding | Fix |
|---|---|
| The new sentence guards dropped true statements ("My brother installed our balcony solar", "My parents built the house. It is not listed") | Guards work per clause and only on other people's property |
| "Not sure whether it is listed" filled "Yes"; negated and asked timelines filled; a hedge "two metres high" became the neighbour distance; feet read as metres; a child's birthday taken as the date of birth; "asbestos was removed" raised the flag | Each has a guard and a test |
| A rule resting on a model reading filled the cabinet answer | It proposes "Yes" at 60 %, a person confirms |
| A correction reached only one copy for date of birth and photo quality | Every same-title item takes it |
| The geocoder answered with another house number; an ensemble prefilled "Yes"; the flag said "permit needed" | Another number is "unknown"; an ensemble is a flag only; the flag says "clarify the permit" |
| The home's own garage counted as the neighbour on the map | Outlines under 40 m² are ignored |
| Signatures counted as "needs human" rows; screen help panel on every page; small tap targets on phones | Signature pill, the screen help was removed by Deyan in his merge, 44 px targets |
| The address check had no place in the video | 10 seconds at 1:35 in `docs/DEMO.md` |

Open after round 2: the app opens on an example visit instead of an empty one, the pipeline panel counts are not refreshed after a later photo import, German handover values, the calibration chart, a pitch deck, business numbers.

## Redesign: one question at the start, records per customer, a guided visit

- **Home** asks "Who are you?": consultant, homeowner, or the customers list. No records, no jargon on the first screen.
- **Guided site visit** (`public/guide.mjs`): intro, then Talk (record, upload a recording, upload a transcript), Photos (six photos with examples and a retake check), Review (answers that need a decision, follow-ups). The consent, voice assistant and "ask at next pause" chain is gone from this path; follow-ups appear only at the end.
- **Customers** is a table of records (name, address, type, date, status). A record has Overview, Checklist, Photos, Handover and Conversation. The overview is four rows that say what was captured, then what is still open.
- **Self check-in**: back button, pause, and resume from where the customer stopped ("Welcome back").
- **Demo** is separate from real customers and is never saved to them.
- Checked on 390x844 and 1366x860 in three review rounds, 0 console errors; 108 unit tests, 20 browser tests.
- Not verified here: anything that needs the OpenAI key (transcription, photo reading, the voice call). Test these on the deployed app.

