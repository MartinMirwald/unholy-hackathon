# Reonic Site Visit Copilot

Photos and the conversation from a home visit go in. The installer's Reonic checklist comes out filled, with the evidence for every answer and flags for what is missing, contradictory or easy to overlook. A phone-first web app for the consultant on site and the planner in the office.

Reonic track · CSEE x OpenAI Hackathon, Munich, December 2026.

## Quick start for reviewers

1. `npm ci && npm start` (Node 22+), then open http://localhost:4173. No API key needed: local rules and photo labels.
2. Fastest path, no sign-in: open `http://localhost:4173/#demo` (the demo picker has no button on Home; it opens by this link) → **Quick tour: every status and flag**. Overview → *Follow-ups*: "Review meter cabinet replacement · €3,500 quoted", "Possible asbestos roof: verify the material" and "Resolve conflicting evidence" (the heating photo shows a tank, the homeowner said "There is no hot water tank"). Tab **Checklist**: filters *Conflicts 1*, *To check*, *Still open*, *Answered*; **Export JSON** gives the brief's format.
3. A real Reonic conversation: open `/#demo` → **Visit 1 · Heat pump and PV** → tabs **Overview**, **Checklist** (evidence per answer), **Talk** → **Add an email** → "In 2-3 months would suit us after all." → **Add and analyze**: the Checklist opens with a conflict. The **Talk** tab also has **Add recording** and **Upload transcript**.
4. Consultant: **I'm the consultant** → **Use demo account** (`demo@consultant.test` / `reonic-demo`) → **Start a site visit** → name → **Continue** → **Let's start** → **Replay sample visit** (or **Skip to the end**) or **Upload a transcript** → settle the costly questions → **Continue to photos** → **Take photo** or **Choose from gallery** → **Continue to review** (*Flags for the planner* at the top) → **Finish visit** → the record with Overview, Talk, Checklist, Photos, Handover.
5. Homeowner: **I'm the homeowner** → **Use demo account** (`demo@homeowner.test` / `reonic-demo`) → **Start your self check-in** → **Start** → answer or tap **I don't know** → **Send to my installer**: the sent screen lists what the consultant checks on site.
6. Tests, offline: `npm test` (231 tests), `npm run evaluate`, `npx playwright install chromium && npm run test:e2e` (109 browser tests). Requirement map: `REQUIREMENTS.md`; code tour: `CLAUDE.md`, `ARCHITECTURE.md`.

## The demo in five minutes

```sh
npm ci
npm start          # http://localhost:4173
```

1. **A visit happens.** *the demo picker (`/#demo`) → Visit 1*. A real Reonic conversation (30 minutes, anonymous speakers) and nine unsorted photos go in. The pipeline panel shows the four steps running.
2. **The checklist fills itself.** *Checklist*: every answer shows its photo or its quote. *Photos*: each photo sits in its upload slot. Signatures stay empty.
3. **Gaps and conflicts.** *Overview → Follow-ups* lists the flags: old meter cabinet with the quoted €3,500, a meter reading that does not match the photo, photos the consultant took but did not upload, the account holder's date of birth. Add an email with another timeline (*Talk → Add an email*): the field turns into a conflict, one tap settles it, the checklist updates and marks what changed.
4. **How we know it works.** Home → *How we tested it*: answer keys for all three Reonic conversations with their traps, 24 scripted visits, four hand-written ones, and the checks that still fail. `npm test`, `npm run test:e2e`, `npm run evaluate`.

Without an API key everything above runs on local rules and our photo labels. With `OPENAI_API_KEY` in `.env` the same buttons run the model pipeline (see *Enable the OpenAI pipeline*).

More to show: *Import photos* takes many photos at once (try the corrugated roof and the half-timbered house from the challenge images); *Checklist → Other checklist* fills a different checklist with conditional items; *Checklist → Export JSON* gives the output format from the challenge brief; *Address check* asks the Bavarian monument register whether the building is listed; *Start recording* is the live voice copilot.

## The guided Talk step

The consultant's Talk step is the same in all three modes (Record now, Upload a recording, Upload a transcript), plus *Notes only, no audio* and *Replay sample visit*. The Photos step cannot be reached around it: the gate (item 5) decides.

1. **Where the questions come from.** The checklist itself, flattened from its blocks (`missedItems` in `public/visit.mjs`): one question per field title, with a tier (1 costly if missed, 2 important, 3 nice to have), why it matters and the exact words to say, in English and German. Plus deterministic follow-up rules on what was said (`followUps`): old meter cabinet, roof material and asbestos, heat pump outdoor unit and noise, hot water tank space, narrow access, main fuse rating, heritage protection, wallbox and parking, battery location, existing PV, solar thermal, and numbers said with a hedge. With a key, the transcript extraction may add model follow-ups (`followUps` in the `visit_transcript` schema); the rules alone work offline.
2. **Record now.** A consent card first: everyone present agreed, the audio is deleted once it is text, § 201 StGB, and a notes-only option. While recording, a compact panel shows at most five open questions, costliest first; a row turns green with the quote that answered it, and after a pause one quiet nudge appears, once per question. *Private pause* stops recording and streaming. Without a live key or offline the card says so and the audio is recorded for later transcription; if that fails, the screen offers retry, upload a transcript, notes or the replay, never a dead end.
3. **Replay sample visit** feeds Reonic transcript 1 through the same live panel and the same analysis at 20x (about 90 seconds), so a demo never depends on the microphone. **Skip to the end** runs the rest of the transcript through the same analysis at once; **Stop replay** analyses only what was played so far.
4. **After any mode: what the conversation left open**, grouped by tier, each with the question, why it matters, and *Ask now* (answer inline), *Customer will send* or *Not applicable*; then *Suggested follow-ups from what was said*. Answers typed here or arriving later update the rows at once.
5. **The gate** (`talkGate`): Photos opens only when a transcript exists and every tier 1 question is answered or marked; Finish needs the same plus the tier 1 photos (meter cabinet, meter 1.8.0, service connection box). One sentence says what is missing, one button goes there. Counts use the one rule of `counts()` in `home.mjs`.

Tests: `tests/talk-follow-ups.test.mjs` (the three Reonic transcripts, German sentences, negations, the gate, the export) and `e2e/talk-guided.spec.mjs` (each mode, the gate, the replay).

## Pipeline design

Separate steps with one job each, not one giant prompt. Every step has its own input and output, its own test, and (with a model) its own trace.

```mermaid
flowchart LR
  P[Unsorted photos] --> S1a[1a Sort: strict slot check, run twice]
  P --> S1b[1b Read: coded findings + slot suggestion]
  P --> Q[Quality: blur, glare, finger, dark]
  T[Transcript, voice note, email] --> S2[2 Extract facts with segment, basis, revises]
  T --> V[Verify: spelled-out meter numbers]
  O[Address] --> S2b[Open data: monument register, building map]
  S1a --> X[3 Cross-check]
  S1b --> X
  Q --> X
  S2 --> X
  V --> X
  S2b --> X
  X --> F[4 Fill: value, status, evidence, confidence]
  F --> FL[Flags for consultant and planner]
  U[Correction, new photo, new message] --> X
```

| Step | What it does | Where |
|---|---|---|
| 0 Checklist | Flattens any Reonic checklist (blocks, segments, items) and keeps the show/hide conditions | `flattenChecklist` in `public/visit.mjs` |
| 1a Sort photos | A strict check of six slots with hard visibility rules ("serial number and 1.8.0 reading in the same frame"). Runs twice; only two agreeing checks attach a photo on their own | `observePhoto`, `reviewPhoto` in `server.mjs`, rules in `public/photo-review.mjs` |
| 1b Read photos | One call that answers in fixed codes only: fuse type, wooden board, meter type and reading, roof covering, obstacles, half-timbering, heating, hot water, wallbox. It also suggests a slot for the other ten upload slots. A closed cover is "not visible", never a guess | `describePhoto` in `server.mjs`, `photoFindings` in `public/photo-review.mjs` |
| Quality | Brightness and detail in the browser before upload, then blur, glare, fingers and cropping from the model. Fills the checklist's own "Photo quality check" item | `photoData` in `public/app.mjs` |
| 2 Extract facts | One call returns every statement that answers an item, with its segment index, who said it, how solid it is (`measured`, `document`, `stated`, `estimate`) and whether it corrects an earlier answer. It does not resolve contradictions. Without a key, `public/transcript-rules.mjs` does the same deterministically | `transcriptFacts` in `server.mjs` |
| Verify | Deterministic parsers check what the model returned: a meter number spelled "one E S Y, one one six one…" must parse to the same digits, otherwise the field asks for a person | `spokenSerial`, `public/numbers.mjs` |
| 3 Cross-check | First what was said: a measurement or a document beats an estimate, a later correction replaces the earlier answer, and the superseded quote stays visible. Then photo against conversation: agreement raises the confidence, disagreement is a conflict with one option per source. "Not sure" never overrules a definite photo, it keeps a person in the loop. A photo the consultant mentions but did not upload is told apart from a photo nobody took | `review` in `public/visit.mjs` |
| 4 Fill | Radio: one option. Checkbox: all that apply. Free text: a short answer. Image: the photos. Signature: empty. Status is `filled`, `missing`, `conflict` or `needs human` (confidence below 65 %, personal data, hedged answers). Conditional items are filled only while shown | `review`, `exportChecklist` |
| Flags | Rules of thumb from the brief: screw-in fuses or a wooden board → cabinet replacement; corrugated fibre cement → possible asbestos (with the year of construction against the 1993 ban); main fuse not readable → confirm, do not guess; rotating-disc meter → meter change; no tank with a heat pump → plan one; under 5 m to the neighbours; passage under 75 cm; existing PV, solar thermal, wallbox; spoken meter reading ≠ photographed one; the contract holder is another person | `review` |
| Refine | A correction or a confirmation is the highest source. It stays in place when new evidence arrives, and the evidence is offered as a suggestion. Every change marks the fields it moved | `state.edits`, `changed` in `public/app.mjs` |

Why two photo calls: the strict check is deliberately conservative (it attaches a meter photo only when number and reading are readable). The reading step is what spots the old cabinet or the asbestos roof. A reading that nothing else supports is capped at 85 % confidence, and below 65 % the answer is prefilled but waits for a person.

## How we tested

There is no hidden test set, so we built our own.

| Suite | What it checks | Result offline (local rules, labelled photos) |
|---|---|---|
| Reonic transcripts 1 to 3 | Hand-written answer keys for the three real conversations plus our photo picks: 58 answers and 21 flag checks. The keys contain the traps: "as soon as possible" that becomes "in four to six months", a neighbour distance guessed at six metres and measured at 3.60, a forgotten second meter, a balcony kit the family forgot, the wife as contract holder | 76 of 79, no wrong value, 3 left empty |
| Scripted variants | 24 generated visits over cabinet, tile, hot water, wallbox, timeline | 120 of 120 |
| Hand-written visits | 4 short visits with indirect wording | 19 of 20 |
| Synthetic cases | 13 invented English and German snippets on meters, cabinets and the connection box, paired with labelled challenge photos | 22 of 24 (the two misses are German sentences the local rules do not read) |
| Adversarial sentences | The neighbour's house, hypotheticals, negations, a timeline corrected twice, asbestos said out loud. Written by an independent reviewer, now unit tests | the reviewers' sentences pass after the fixes (7 of 8 failed in round 1, a second round found 9 more, also fixed); new wording will still find gaps, which is what the model path is for |
| Model-written visits | `npm run evaluate -- --model`: the model writes 24 conversations from answer keys, then extracts them again; also scores the three real transcripts with the model | needs a key |

`npm run evaluate` prints every miss with the expected answer and the reason. The same report is the *Evaluation* page, with a confidence calibration chart per suite.

**Read the first number with care.** The local rules were written while reading these three transcripts, so 76 of 79 shows what the rules cover, not how they generalise. Generalisation is what the model path and the model-written visits measure.

Automated checks:

- `npm test`: 231 tests. Rules and edge cases (`tests/rules.test.mjs`, `tests/review.test.mjs`), numbers in German and English, photo review decisions, and `tests/pipeline.test.mjs`, which runs the real server against a local stand-in for the OpenAI API. The stand-in also validates every request: each JSON schema must be valid for strict structured output.
- `npm run test:e2e`: 109 browser tests in headless Chromium, offline (6 for the guided Talk step in `e2e/talk-guided.spec.mjs`, 4 for the checklist flow below, 4 for what a first-time judge does in `e2e/judge-path.spec.mjs`, 6 for home, the guided visit, records, the demo label, the self check-in with pause and its voice call, the rest for photos, the camera, languages, the consultant's live voice and the spatial workspace). `tests/static-files.test.mjs` checks that every module the pages import is served and cached. The demo story (visit in, checklist filled, conflict flagged and fixed, export), batch import with the asbestos roof, another checklist with conditional items, the photo step with a stubbed model, and the live voice flow.
- `npm run check`, and CI on every push.

## Known limitations

- **Not verified against the live API on this branch.** The photo-reading step (`photo_findings`), the richer transcript schema (`basis`, `revises`, `photoMentions`, `speakers`) and the Langfuse scores were built and tested against a local stand-in. Run one test visit with a key before the demo (see `docs/VERIFY_WITH_KEY.md`).
- **The local rules are English and fitted to three conversations.** They are the offline fallback and a regression suite. German conversations need the model.
- **Photo facts offline come from our hand-written labels**, matched by the original file name. With a vision key the model reads the photo.
- **The guided camera is tested with Chromium's fake camera only.** Frames, level and the fallback to the phone camera are covered by `tests/camera.test.mjs` and `e2e/camera.spec.mjs`; a real phone camera and the iOS tilt-sensor permission still need a test on a device (see `docs/SPEC.md`, Guided camera).
- **Ambiguous scenes need one tap.** A lawn or a wall cannot be told apart as "heat pump location" or "wall penetration" from one photo. The model suggests, the consultant confirms.
- **Known misses** (shown on the Evaluation page): the desired size when it is only implied ("ten, eleven is plenty"), details of an existing system, the lowest point of the access route when it is measured in another sentence, "leave the charger off the quote".
- **No speaker identification offline** beyond "who measures and photographs is the consultant". A played video or a phone call is ignored when it has three lines or fewer.
- **Address check needs internet.** The monument register covers Bavaria; a missing entry prefills nothing, because the register lists known monuments only. The building map measures house wall to neighbour wall, not the outdoor unit. Both are hints a person confirms. The address goes to a public geocoder (Photon), so use it with the customer's consent.
- **Independent review, 12 December.** Four reviewer agents that had not seen the code being written checked challenge fit, product, code and open data. Their findings and what was fixed are in `docs/CHANGES.md`. Still open: German conversations and negations the local rules do not know, a not-applicable status, per-part photo slots in the export.
- **Test visits pair photos and conversations ourselves.** Reonic's photos and transcripts are not linked, so a flag such as "the photographed meter shows a different reading" demonstrates the check, not a fact about that household.
- **Prototype sign-in, browser only.** Accounts, records and the session live in this browser (see *Sign in and languages*). It keeps two users of one demo device apart; it does not protect data from someone who has the device.
- **Images:** only the AI-generated challenge photos are used. No public images.

## Run locally

Requires Node.js 22 or later and the challenge archives already in this repository.

```sh
npm ci
npm start
```

Open http://localhost:4173. To preview the phone layout on a computer, switch on the device toolbar in Chrome or Edge DevTools. Camera and microphone capture on a physical phone need HTTPS. The local server binds to 127.0.0.1 by default.

Open `/#demo` for the sample visits, or sign in and **Start a site visit** for a blank one. In a record, the **Talk** tab takes a Reonic JSON transcript or a plain-text transcript (**Upload transcript**), a recording (**Add recording**) or an email (**Add an email**); the **Photos** tab takes photos with **Import photos**. The active visit, recorded audio, transcripts and photos are stored in this browser.

## Offline browser tests

`npm run test:e2e` drives the app in headless Chromium: the demo story, batch import, another checklist, the photo step with a stubbed model, and the live voice flow (start a recording, join the live copilot, have it ask a question, answer it, cancel a second question, leave and stop). Chromium supplies a fake microphone, and the tests replace the WebRTC connection and every OpenAI endpoint with scripted stand-ins, so they need no API key and make no paid calls, even with a private `.env`. They start their own server on port 4199 (set `E2E_PORT` to change it).

```sh
npx playwright install chromium
npm run test:e2e
```

**Two specs are flaky, honestly reported.** In the final checks on 12 December the full suite ran four times with `CI=1` (two retries per test): 100 of 101, then 101 of 101 three times (the last two after the final change, with no retry needed).
- `e2e/spatial-survey.spec.mjs:41` (Field Atlas, outside the brief): the typed meter reading "48312.8" sometimes has not been saved when the test reads the stored record, which still holds the photo's "48312.7". It failed in run 1 on all three tries, and in 1 of 5 runs in isolation. It is a timing race between typing and saving, not a wrong value.
- `e2e/camera.spec.mjs` "German: the sheet speaks German": failed once on its first try during the fixes and passed on the retry. It passed 6 of 6 times in isolation. The cause was not found.
Without `CI=1` there are no retries, so expect either spec to fail now and then; rerun it alone before treating it as a real failure.

## Transcribe without an API key

Set up the local Faster Whisper engine once. It runs on the computer hosting the app. The warm-up downloads the multilingual base model. Subsequent transcription reads the cached model and keeps the audio local.

On Windows with Python 3.13:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-transcription.txt
.venv\Scripts\python.exe scripts\transcribe.py --warmup
npm start
```

On macOS or Linux, use `python3 -m venv .venv` and `.venv/bin/python` for the equivalent commands. You can set `REONIC_WHISPER_PYTHON` to use a different Python environment or `REONIC_WHISPER_MODEL` to use a different cached model. Restart the server after setup.

Stop a recording to transcribe it automatically, or choose **Talk → Add recording** for an existing audio file. Each recording has a playback and download control, and a **Read transcript** button when ready. On failure, the recording card offers **Try again** and **Upload a transcript**. Local transcripts have timestamps and leave speaker identity unspecified. The [Faster Whisper project](https://github.com/SYSTRAN/faster-whisper) documents the underlying engine.

## Let the copilot ask a question

While recording, **Live copilot** displays a question for an open checklist item. **Ask at next pause** queues one question. After about 1.5 seconds of quiet, the app speaks and logs it as a Copilot line. The consultant can cancel before or during speech. Optional browser live captions let the checklist update during the visit. Without live captions, the question uses the checklist and notes already available. The final recording still gets transcribed after stopping.

### Join with WebRTC

Add `REONIC_REALTIME_API_KEY` to the private, git-ignored `.env` in the project root, then run `npm start`. Use a project key with access to GPT-Realtime. This separate variable enables live voice while keeping the other demo features in local mode. If it is absent, the server can use `OPENAI_API_KEY` for live voice.

1. Start a visit recording, select **Turn on voice assistant** in the *Live copilot* panel, then **Connect live voice** with everyone’s agreement. This is the point at which streaming and API usage begin.
2. Tap **Ask at next pause** to read the displayed checklist question in the device's speech voice. **Hands-free follow-ups** checks the same catalog after completed, transcribed turns. A person starting to speak cancels playback.
3. **Leave live session** closes the voice connection. The local audio recording continues until you stop it.

Live voice uses `gpt-realtime-2.1-mini` by default and is metered separately from local transcription. The default session lasts 1800 seconds (a whole visit); if the call drops or reaches the limit while the visit is still recording, the browser reconnects up to three times in a row. Set `REONIC_REALTIME_MODEL` or `REONIC_REALTIME_SECONDS` to change the model or session limit. The time limit is not a project spending cap. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) · [WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc) · [Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)

The homeowner self check-in is public, so the server limits what one address can spend: `REONIC_CUSTOMER_TURNS_PER_MINUTE` (default 30 typed assistant turns per minute), `REONIC_REALTIME_CALLS_PER_10_MIN` (default 6 live calls per 10 minutes), `REONIC_REALTIME_MAX_CONCURRENT` (default 10 live calls at once for the whole server) and `REONIC_CUSTOMER_CALL_SECONDS` (default 900, the fixed length of a homeowner call; the browser cannot raise it). Over a limit the server answers 429 and the check-in continues with its built-in typed questions. The limits are kept in memory per server process. Behind a proxy set `TRUST_PROXY=1` (automatic on Vercel and Render) so the caller's address is read from `X-Forwarded-For`. Live voice uses `REONIC_REALTIME_API_KEY`, or `OPENAI_API_KEY` when that is not set.

The catalog in `visitQuestions` ties each English and German question to an exact field in the supplied Reonic checklist. To expand it, have Reonic confirm the source field and wording, then add the question and a test for when to ask or skip it. The visit transcript can resolve fields and affect which question is eligible. The browser reads the catalog text itself.

## Enable the OpenAI pipeline

Set `OPENAI_API_KEY` in the server environment before running `npm start`. The default text and vision model is `gpt-6-luna` with low reasoning effort. The transcription model is `gpt-transcribe`. If the configured model is unavailable to the key, the server tries the models in `OPENAI_MODEL_FALLBACK` (default `gpt-6.1-terra`) and logs each switch. Rate limits and server errors are retried twice; the user sees the cause (key rejected, no credits, rate limit, model not available). Override them with `OPENAI_MODEL` and `OPENAI_TRANSCRIPTION_MODEL` for the models available in your project. With a key configured, submitted photos and transcripts go to OpenAI for analysis. When the local engine is unavailable, the app uses OpenAI for the full audio transcription.

### Photo evidence

Photo analysis can use its own project key via `REONIC_VISION_API_KEY`. If a project key is already configured for live voice, `REONIC_VISION_USE_REALTIME_KEY=1` enables it for photo analysis too. Restart the server after changing the setup. Adding a real photo with vision enabled makes two API calls in parallel (the strict slot check and the reading step), followed by a second strict check only when the first finds enough evidence for automatic assignment.

### Meter OCR and photo research

The visit photo workflow can use a local PaddleOCR worker to check exact meter readings and serial numbers. On Windows, run `python -m venv .data/ocr-venv` and then `.\.data\ocr-venv\Scripts\python.exe -m pip install paddlepaddle==3.3.1 paddleocr==3.8.0` from the project directory. Use `.data/ocr-venv/bin/python` on Unix, or set `REONIC_OCR_PYTHON` to a compatible interpreter. Restart the server. The worker downloads its PP-OCRv6 models on first use. A matching, labelled reading fills automatically. A single-reader result or disagreement gets Yes/No buttons. An unavailable OCR worker leaves proposals for review. The meter-photo slot still requires its own evidence, and the spatial departure checklist retains its human confirmation.

The app saves a photo on the device before analysis; until its verdict is in, it fills nothing. A photo that fits no checklist slot (the verdict asks where it belongs) and any photo with a consultant context note appear in Handover under Visit photo context. Context photos never fill a slot and never count as done. Non-meter overview photos that stay unassigned or have no readable technical text get an infrastructure review. Recognized planning topics with visible concerns can trigger a live web search using the vision key. Only a generic topic goes to the search, and cited guidance and published price examples are shown in the photo panel. Search costs depend on the selected API model. Set `REONIC_PHOTO_SEARCH_MODEL` to override the default `gpt-6.2-astra`. The local Python worker requires a runtime with Python and PaddleOCR installed. A standard Vercel deploy uses the single-reader review path.

Automatic photo assignment requires two checks to agree on the subject and the visibility criteria for the same checklist slot. A meter close-up needs the serial number and the 1.8.0 register with its reading in the same frame. An electrical enclosure with a printed amperage still needs a label or human confirmation to establish its purpose. The strict check itself returns no technical values. Those come from the separate reading step, in fixed codes and with capped confidence: fuse type, wooden board, meter type, a readable 1.8.0 value, roof covering, obstacles. The cross-check turns them into answers and flags (screw-in fuses → cabinet replacement, corrugated sheets → possible asbestos) and compares them with the conversation. Whatever is hidden or unreadable stays open: a closed cover is never guessed.

The photo card and visit reminders explain why a photo needs a retake or confirmation. A consultant can confirm an appropriate slot after checking it, and that decision replaces any automatic assignment. Photos from previous versions remain in the visit and can be re-confirmed under the current rules. Here, two checks are deliberately conservative, and ambiguous room, yard, and wall photos can be assigned by the consultant.

Run `npm run evaluate:photos` against a running server with vision enabled. This sends the 48 fictional Gemini photos and records the automatic decision for each. For a smaller run, use `npm run evaluate:photos -- --ids 2,11,19,20,35`.

The transcript pipeline extracts facts and commitments and reconciles the evidence against the actual Reonic checklist. It leaves unsupported fields open and marks signatures as awaiting a person. The local demo uses a small set of text rules, labelled challenge photos, and basic brightness/detail checks on new uploads.

**Run model simulation** generates 24 transcripts from predefined answer keys and scores the model’s extraction on them and the four hand-written transcripts separately. This uses multiple API calls. To run it in the terminal, use `npm run evaluate -- --model`. Image labels are fixed for both groups. The scripted and model-written reports cover five fields; the three Reonic transcripts are scored on their full answer keys. None of them measures vision performance (photos are labelled) or establishes production calibration. `npm run evaluate:photos` is the check for the photo step.

The sizing check is a planner review hint for the demo scenario. Its thresholds are prototype heuristics. The cost list displays quoted amounts where a cabinet quote is present and uses relative impact for gaps without a quoted price. This is a single-device prototype with checklist-bound voice questions. Native app packaging is future work.

## More sources and other checklists

- **Email or message** (*Talk → Add an email*): read like the conversation, shown as "Email" in the evidence. A later message that disagrees with the visit is a conflict, not a silent overwrite.
- **Building map**: OpenStreetMap building outlines (Overpass API) give the distance from the house wall to the nearest neighbouring building. It prefills "How far is the heat pump's location from neighbouring buildings?" at 50 %, ranked below everything said or measured on site, and words the noise flag as a map hint. Verified live on 12 December. © OpenStreetMap contributors (ODbL).
- **Address check**: the Bavarian monument register (Bayerisches Landesamt für Denkmalpflege, open WMS) through an address search (Photon, OpenStreetMap data). It prefills "Is the building listed?" at 60 % so a person confirms, and raises a planner flag for a listed building or a protected ensemble. `opendata.mjs`.
- **Any checklist**: *Checklist → Other checklist* imports a Reonic checklist JSON or loads `examples/checklist.electrical.en.json`. Items are matched by id (model) and by title (rules), image slots are offered to the photo step by title, and `conditionalAction` (show or hide on a selected part) decides what is filled.
- **Ask for what is missing**: the handover drafts an email to the homeowner in English or German with the open items they can answer. It is a draft; nothing is sent.

## Rules, numbers and tracing

- **Numbers** in `public/numbers.mjs`: German and English separators (48.312,7 / 48,312.7) and spoken numbers in both languages.
- **Photo labels** in `public/photo-labels.mjs`: our hand-written labels for the 48 challenge photos. Offline, an uploaded challenge photo with its original file name uses these labels instead of the vision model.
- **Answer keys** in `public/visit.mjs` (`reonicCases`): each expected answer names the segments or the photo it comes from.
- **Langfuse**: set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and optionally `LANGFUSE_HOST`. Every model call is a trace (photos included), tagged with its pipeline step and grouped into one session per visit. Scores are computed in code (for example whether the second photo pass agreed with the first) and sent when the consultant corrects a suggestion. `npm run evaluate` records a dataset run with the field accuracy per visit, so two versions can be compared. Setup and the three judge prompts: `docs/LANGFUSE.md`. Not verified in our sandbox, where the Langfuse packages are stand-ins.

## Two ways in: the consultant and the homeowner

The app opens with one question: **who are you?**

- **I'm the consultant** (the brief): a guided site visit, one thing per screen. An intro says what will happen, then three steps: **Talk** (record with one tap, or upload a recording or a transcript), **Photos** (the six photos the planner needs, each with an example picture and a check for glare and blur), **Review** (the few answers that need a decision, and what to do before leaving).
- **I'm the homeowner**: a self check-in before the visit, alone on the phone. An assistant asks what a homeowner can answer (about 14 questions), explains a question when asked, accepts "I don't know" without inventing an answer, and then guides five photos that are safe to take. **Talk instead** starts a voice call with OpenAI's live voice model: it leads the conversation like a person, handles side remarks, and files each answer through a tool call that the app checks against the allowed options (a made-up option is refused and the model has to ask again). It can be paused and continued. This extends the brief's stretch goal "ask the homeowner for missing info".
- **Customers** is the database: one record per customer with name, address, date and status. A record has its own sections: Overview, Checklist, Photos, Handover and the Conversation. Every self check-in answer is marked "Customer said" with the customer's own words as evidence.
- **Demo** is separate (opened by `/#demo`, no button). A demo visit carries a banner and is never saved to the customers.

How customer mode works: the agenda (what is open, what comes next) is plain code in `public/customer.mjs`. The model is asked one thing per turn through `POST /api/customer-turn`: read the reply against the question that was asked, and word the next sentence. Without a key, simple local rules do both. Limits: records live in the browser, so the customer and the consultant share one device unless a shared database is connected; the voice call was tested with OpenAI's side played by a test, not against the live API, and nobody has listened to it in our sandbox; a call is capped at 15 minutes.

## Sign in and languages

**Sign in (prototype).** Home asks who you are, then *Sign in* or *Create account* for that role (email, password, name; a consultant can add a company). Judges can tap **Use demo account**: `demo@consultant.test` or `demo@homeowner.test`, password `reonic-demo` (created on first use). A consultant has Home, Customers and the guided visit, and can try the homeowner check-in from *See a demo*. A homeowner sees only their own check-in; the consultant pages lead back to it. Signed out, only Home, the sign-in and *See a demo* open; a direct link (`#customers`) asks to sign in and then opens the page. Every record carries the `ownerId` of the user who made it, and the customer list shows only the signed-in user's records. Sign out is in the account menu (avatar in the top bar, sidebar on a desktop).

How it works and its limits, honestly: `public/auth.mjs` hashes passwords with WebCrypto PBKDF2 (SHA-256, 600,000 iterations, a random 16-byte salt per account; older rows are re-hashed at the next sign-in) and never stores them in clear. A session ends after 30 days, and all open tabs follow a sign-out or a sign-in in any one of them. Accounts are rows in the browser's IndexedDB (`reonic-auth`), the signed-in user is `session` in localStorage. There is no server-side check: anyone with the device and its browser profile can read the rows or edit the session. This is a demo of the flow, not security. The storage is one small interface (`getAccount`, `putAccount`, `getSession`, `setSession`); the planned replacement is **Supabase Auth**, which swaps that store and keeps the rest of the app.

**English / Deutsch.** Every screen has an **EN | DE** switch in the top bar (also the sign-in, the guided visit and the check-in). It is one language state for the whole app (`public/i18n.mjs`: `t(key)`, `getLanguage()`, `setLanguage()`, `onLanguageChange()`), kept in localStorage and on the open visit (`state.language`), so the transcription language, the live voice and the handover follow it. Switching keeps everything that is open. The standard checklist has German titles for all of its fields, sections and options, keyed by item id; the filed values stay the canonical English options in the data and the export. Photo cards, photo readings, slot names in flags, evidence labels (speaker roles, photo names, rule reasons) and the cross-check notes (superseded answers, "Sources disagree", hedged answers, personal data, photo quality) are shown in German through `labelText` and `noteText` in `public/i18n.mjs`; the data and the JSON export stay English. Still English in German mode: the evaluation page, the quoted words themselves, some free-text values the local rules write (for example "72 cm wide × 192 cm high"), the demo's place name, and any note outside the known sentence patterns (it falls back to English).

## Field Atlas (spatial workspace)

`/survey` is a second workspace by the team: room layouts in 3D, meter evidence per room and a departure check. It requires an internet connection. It is outside Reonic's brief and not part of the checklist demo. Details: `docs/FIELD_ATLAS.md`. The workspaces and API are public. Keep customer visits out of any Supabase project connected to a public demo.

## Documents

- `docs/SPEC.md`: what the challenge asks for, the team's merged ideas, and the status of each.
- `docs/DEMO.md`: the demo script, the pitch outline and how to put numbers on the business impact.
- `docs/VERIFY_WITH_KEY.md`: the checks to run once with an API key before the demo.
- `PHOTO_EVALUATION.md`, `TEAM_HANDOFF.md`: earlier notes on the strict photo check and the voice work.
