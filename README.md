# Reonic Site Visit Copilot

A phone-first web prototype for consultants who capture photos and conversations during a site visit, and planners who turn that evidence into an offer.

## Run locally

Requires Node.js 22 or later and the challenge archives already in this repository.

```sh
npm ci
npm start
```

Open http://localhost:4173. To preview the phone layout on a computer, switch on the device toolbar in Chrome or Edge DevTools. Camera and microphone capture on a physical phone need HTTPS. The local server binds to 127.0.0.1 by default.

## Try the demo

1. Expand **Planner summary** in the example visit. Open the **Before you leave** reminders to inspect the quoted cabinet cost, unreadable meter photo and PV sizing review.
2. Open **Retake the meter photo**, then **View photo guide** and **Use sample retake**. The second example has a readable 1.8.0 reading and still needs a serial number. For a completed capture, use **Photograph the service connection box** and its sample retake.
3. Open **Checklist**, expand **Roof pitch**, and save a correction. The evidence becomes the consultant correction. Assign photos in **Photos** when needed.
4. Open **Handover** and switch to **Deutsch**. Original transcript quotes remain in their source language. The demo cabinet quote comes from Reonic example transcript 1.
5. Open **Evaluation** to see separate results for 24 scripted visits and four independently written visits, with a confidence chart for each. Run the same evaluation with `npm run evaluate`.

Use **New visit** for a blank visit, or import a Reonic JSON transcript or a plain-text transcript in **Conversation**. The active visit, recorded audio, transcripts and photos are stored in this browser once capture finishes.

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
3. On a supported desktop browser, choose **Share screen**, select a window or tab and verify the preview. **Send frame and ask** sends one still image to the voice session for a spoken follow-up about the visible detail. **Send screenshot** provides the same interaction from an image file on a phone.
4. **Leave live session** closes the voice connection and screen capture. The local audio recording continues until you stop it.

Live voice uses `gpt-realtime-2.1-mini` by default and is metered separately from local transcription. The default connection limit is three minutes. Set `REONIC_REALTIME_MODEL` or `REONIC_REALTIME_SECONDS` to change the model or session limit. The time limit is not a project spending cap. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) · [WebRTC guide](https://developers.openai.com/api/docs/guides/realtime-webrtc) · [Voice activity detection](https://developers.openai.com/api/docs/guides/realtime-vad)

## Enable the OpenAI pipeline

Set `OPENAI_API_KEY` in the server environment before running `npm start`. The default text and vision model is `gpt-6.3-astra` and the transcription model is `gpt-transcribe`. Override them with `OPENAI_MODEL` and `OPENAI_TRANSCRIPTION_MODEL` for the models available in your project. With a key configured, submitted photos and transcripts go to OpenAI for analysis. When the local engine is unavailable, the app uses OpenAI for the full audio transcription.

The pipeline classifies photos into checklist slots, checks for task-specific problems, extracts transcript facts and commitments, and reconciles the evidence against the actual Reonic checklist. It leaves unsupported fields open and marks signatures as awaiting a person. The local demo uses a small set of text rules, labelled challenge photos, and basic brightness/detail checks on new uploads. A consultant can assign uploaded photos or correct fields in either mode.

**Run model simulation** generates 24 transcripts from predefined answer keys and scores the model’s extraction on them and the four hand-written transcripts separately. This uses multiple API calls. To run it in the terminal, use `npm run evaluate -- --model`. Image labels are fixed for both groups. The reports cover five fields and do not measure vision performance or establish production calibration.

The sizing check is a planner review hint for the demo scenario. Its thresholds are prototype heuristics. The cost list displays quoted amounts where a cabinet quote is present and uses relative impact for gaps without a quoted price. This is a single-device prototype with checklist-bound voice questions. Mobile screen capture depends on browser support. Native app packaging is future work.

OpenAI setup references are available in the [quickstart](https://developers.openai.com/api/docs/quickstart), the [vision guide](https://developers.openai.com/api/docs/guides/images-vision), and the [transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text).
