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

Use **New visit** for a blank visit, or import a Reonic JSON transcript or a plain-text transcript in **Conversation**. Microphone recording and playback work locally on a supported browser. Optional browser live captions can feed the checklist during a recording. The consultant can read the next question aloud using the app. Recorded audio is held for playback in the current page. The active visit, typed or transcribed notes and photos are saved in this browser.

## Enable the OpenAI pipeline

Set `OPENAI_API_KEY` in the server environment before running `npm start`. The default text and vision model is `gpt-6.3-astra` and the transcription model is `gpt-transcribe`. Override them with `OPENAI_MODEL` and `OPENAI_TRANSCRIPTION_MODEL` for the models available in your project. With a key configured, submitted photos and transcripts go to OpenAI for analysis, and a recording without usable live caption entries is uploaded after capture for transcription.

The pipeline classifies photos into checklist slots, checks for task-specific problems, extracts transcript facts and commitments, and reconciles the evidence against the actual Reonic checklist. It leaves unsupported fields open and marks signatures as awaiting a person. The local demo uses a small set of text rules, labelled challenge photos, and basic brightness/detail checks on new uploads. A consultant can assign uploaded photos or correct fields in either mode.

**Run model simulation** generates 24 transcripts from predefined answer keys and scores the model’s extraction on them and the four hand-written transcripts separately. This uses multiple API calls. To run it in the terminal, use `npm run evaluate -- --model`. Image labels are fixed for both groups. The reports cover five fields and do not measure vision performance or establish production calibration.

The sizing check is a planner review hint for the demo scenario. Its thresholds are prototype heuristics. The cost list displays quoted amounts where a cabinet quote is present and uses relative impact for gaps without a quoted price. This is a single-device prototype with review prompts and consultant-triggered speech. Speaker identity and live captions depend on the input. Autonomous spoken interruptions and native app packaging are future work.

OpenAI setup references are available in the [quickstart](https://developers.openai.com/api/docs/quickstart), the [vision guide](https://developers.openai.com/api/docs/guides/images-vision), and the [transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text).
