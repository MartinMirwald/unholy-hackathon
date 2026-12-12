# Field Atlas — AI Site Survey Copilot

A phone-first web prototype for consultants who capture photos and conversations during a site visit, and planners who turn that evidence into an offer.

## Spatial survey / Field Atlas

Open **http://localhost:4173/survey** after starting the server. This new workspace implements the agreed code-driven flow: AI-assisted or hand-drawn schematic rooms, a rotatable 3D view, manual room walkthroughs, separate evidence for multiple electricity meters, offline collection, explicit departure checks and mandatory human verification of serial numbers and 1.8.0 readings. It can be installed as a phone/iPad PWA.

The server stores local development snapshots under `.data/surveys/`. Supabase private Storage and versioned Postgres metadata provide cross-device cloud sync when configured; conflicting edits are held for review. AI recognition requires a vision key and is never simulated as successful in the UI. See [deployment, device installation and demo](docs/SPATIAL_DEPLOYMENT.md), [scope and module contracts](docs/SPATIAL_SURVEY.md), [Supabase setup](supabase/survey.sql) and [Render Blueprint](render.yaml). Cloud provisioning and real-device/model validation are still required. The original conversation workflow below remains available at `/` and keeps its own visit data.

## Run locally

Requires Node.js 22 or later and the challenge archives already in this repository.

```sh
npm ci
npm start
```

Open http://localhost:4173. To preview the phone layout on a computer, switch on the device toolbar in Chrome or Edge DevTools. Camera and microphone capture on a physical phone need HTTPS. The local server binds to 127.0.0.1 by default.

## Try the demo

1. Expand **Planner summary** in the example visit. Open the **Before you leave** reminders to inspect the quoted cabinet cost, unreadable meter photo and PV sizing review.
2. Open **Retake the meter photo**, then **View photo guide** and **Use sample retake**. The second example has a readable 1.8.0 reading and still needs a serial number. The service connection box sample is a labelled demo fixture.
3. Open **Checklist**, expand **Roof pitch**, and save a correction. The evidence becomes the consultant correction. Assign photos in **Photos** when needed.
4. Open **Handover** and switch to **Deutsch**. Original transcript quotes remain in their source language. The demo cabinet quote comes from Reonic example transcript 1.
5. Open **Evaluation** to see separate results for 24 scripted visits and four independently written visits, with a confidence chart for each. Run the same evaluation with `npm run evaluate`.

Use **New visit** for a blank visit, or import a Reonic JSON transcript or a plain-text transcript in **Conversation**. The active visit, recorded audio, transcripts and photos are stored in this browser once capture finishes.

## Offline browser test

`npm run test:e2e` drives the site-visit flow in headless Chromium: start a recording, join the live copilot, have it ask a question, answer it, cancel a second question, leave the live session and stop the recording. Chromium supplies a fake microphone, and the test replaces the WebRTC connection and every OpenAI endpoint with scripted stand-ins, so it needs no API key and makes no paid calls, even with a private `.env`. It starts its own server on port 4199 (set `E2E_PORT` to change it).

Install the browser once per machine:

```sh
npx playwright install chromium
npm run test:e2e
```

The other checks are `npm run check`, `npm test` and `npm run evaluate`.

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

Stop a recording to transcribe it automatically, or choose **Conversation → Import recording** for an existing audio file. Each recording has a playback and download control, and a **Read transcript** button when ready. On failure, use **Transcribe recording** to retry. Local transcripts have timestamps and leave speaker identity unspecified. The [Faster Whisper project](https://github.com/SYSTRAN/faster-whisper) documents the underlying engine.

## Let the copilot ask a question

While recording, **Live copilot** displays a question for an open checklist item. **Ask at next pause** queues one question. After about 1.5 seconds of quiet, the app speaks and logs it as a Copilot line. The consultant can cancel before or during speech. Optional browser live captions let the checklist update during the visit. Without live captions, the question uses the checklist and notes already available. The final recording still gets transcribed after stopping.

### Join with WebRTC

Add `REONIC_REALTIME_API_KEY` to the private, git-ignored `.env` in the project root, then run `npm start`. Use a project key with access to GPT-Realtime. This separate variable enables live voice while keeping the other demo features in local mode. If it is absent, the server can use `OPENAI_API_KEY` for live voice.

1. Start a visit recording, select **Join with WebRTC**, then **Connect live voice** with everyone’s agreement. This is the point at which streaming and API usage begin.
2. Tap **Ask at next pause** to ask the currently displayed checklist question. **Hands-free follow-ups** is optional and considers new questions after completed, transcribed turns. The assistant waits for a pause, and the consultant can cancel. If someone starts talking while the assistant is speaking, Realtime can cut off its playback.
3. **Leave live session** closes the voice connection. The local audio recording continues until you stop it.

Live voice uses `gpt-realtime-2.1-mini` by default and is metered separately from local transcription. The default connection limit is three minutes. Set `REONIC_REALTIME_MODEL` or `REONIC_REALTIME_SECONDS` to change the model or session limit. The time limit is not a project spending cap. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) · [WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc) · [Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)

## Enable the OpenAI pipeline

Set `OPENAI_API_KEY` in the server environment before running `npm start`. The default text and vision model is `gpt-6.3-astra` and the transcription model is `gpt-transcribe`. Override them with `OPENAI_MODEL` and `OPENAI_TRANSCRIPTION_MODEL` for the models available in your project. With a key configured, submitted photos and transcripts go to OpenAI for analysis. When the local engine is unavailable, the app uses OpenAI for the full audio transcription.

### Photo evidence

Photo analysis can use its own project key via `REONIC_VISION_API_KEY`. If a project key is already configured for live voice, `REONIC_VISION_USE_REALTIME_KEY=1` enables it for photo analysis too. Restart the server after changing the setup. Adding a real photo with vision enabled makes one API call, followed by a second check only when the first finds enough evidence for automatic assignment.

Automatic photo assignment requires two checks to agree on the subject and the visibility criteria for the same checklist slot. A meter close-up needs the serial number and the 1.8.0 register with its reading in the same frame. An electrical enclosure with a printed amperage still needs a label or human confirmation to establish its purpose. The photo model provides no technical field values. Numeric readings, roof material, fuse ratings, and replacement decisions stay open for human entry or separate evidence.

The photo card and visit reminders explain why a photo needs a retake or confirmation. A consultant can confirm an appropriate slot after checking it, and that decision replaces any automatic assignment. Photos from previous versions remain in the visit and can be re-confirmed under the current rules. Here, two checks are deliberately conservative, and ambiguous room, yard, and wall photos can be assigned by the consultant.

Run `npm run evaluate:photos` against a running server with vision enabled. This sends the 48 fictional Gemini photos and records the automatic decision for each. For a smaller run, use `npm run evaluate:photos -- --ids 2,11,19,20,35`.

The transcript pipeline extracts facts and commitments and reconciles the evidence against the actual Reonic checklist. It leaves unsupported fields open and marks signatures as awaiting a person. The local demo uses a small set of text rules, labelled challenge photos, and basic brightness/detail checks on new uploads.

**Run model simulation** generates 24 transcripts from predefined answer keys and scores the model’s extraction on them and the four hand-written transcripts separately. This uses multiple API calls. To run it in the terminal, use `npm run evaluate -- --model`. Image labels are fixed for both groups. The reports cover five fields and do not measure vision performance or establish production calibration.

The sizing check is a planner review hint for the demo scenario. Its thresholds are prototype heuristics. The cost list displays quoted amounts where a cabinet quote is present and uses relative impact for gaps without a quoted price. This is a single-device prototype with checklist-bound voice questions. Native app packaging is future work.

## Rules, real test case and tracing

- **Rules** in `public/visit.mjs`: a meter cabinet with screw-in fuses or a wooden board → replacement Yes (citing the photo); rotating-disc meter → meter change; a 1.8.0 reading read aloud that differs from the photographed one → "check which meter"; half-timbered facade → heritage check; heat pump with only an instantaneous heater → plan a tank. When sources disagree the photo is shown before the conversation and a consultant correction overrides both, but the disagreement stays a conflict.
- **Numbers** in `public/numbers.mjs`: German and English separators (48.312,7 / 48,312.7) and spoken numbers in both languages.
- **Photo labels** in `public/photo-labels.mjs`: our hand-written labels for the 48 challenge photos. Offline, an uploaded challenge photo with its original file name uses these labels instead of the vision model.
- **Real case**: Reonic transcript 1 with our photo picks and hand-checked answers (`reonicCases`), scored as its own suite. Offline it only shows what the local rules can do; run `npm run evaluate -- --model` for the model.
- **Langfuse**: set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and `LANGFUSE_BASE_URL` in the server's private `.env`, then restart. Each visit becomes a session; photo reviews, transcript extraction, transcription and live-voice turns are traced with model, tokens and cost, plus code-computed and consultant-feedback scores. With keys present, `npm run evaluate` also records a dataset run. Traces include photos, transcripts and readings by default; set `LANGFUSE_REDACT=1` to mask them for real customer data. Without both keys, tracing is off. See [docs/LANGFUSE.md](docs/LANGFUSE.md).
- **Tests**: `npm test` (all files in `tests/`).

OpenAI setup references are available in the [quickstart](https://developers.openai.com/api/docs/quickstart), the [vision guide](https://developers.openai.com/api/docs/guides/images-vision), and the [transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text).
