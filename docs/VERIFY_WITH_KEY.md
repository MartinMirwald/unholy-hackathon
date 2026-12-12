# Verify once with an API key

The integration branch was built and tested without an API key. Everything that talks to OpenAI was tested against a local stand-in (`tests/pipeline.test.mjs`), which also checks that each JSON schema is valid for strict structured output. The live API was not called. Run these checks once before recording the demo. About 15 minutes and a few cents.

## 0. Setup

```sh
npm ci
echo 'OPENAI_API_KEY=sk-...' > .env      # the key from your hackathon organization
npm run check && npm test && npm run test:e2e
npm start
```

Set `OPENAI_MODEL=gpt-6.2-astra` in `.env`: that model answered a test request with the hackathon credits on 12 December. The repo default is `gpt-4.1-mini`, which OpenAI has deprecated (shutdown 14 January 2027). If the configured model is not available, the server falls back to `gpt-6.2-astra`, then `gpt-6-luna`, and logs the switch. The first log line at startup names the model in use.

## 1. Transcript step (new schema)

1. *New visit → Visit 1*. Step 2 of the pipeline panel should read "N facts from the model".
2. If it falls back to "Local rules" with a toast "OpenAI returned HTTP 400", the schema or the prompt was rejected. The server log has the status. The new parts are `basis`, `revises`, `speakers` and `photoMentions` in `transcriptFacts` (`server.mjs`).
3. Check on the Checklist page:
   - "When should the project be carried out?" is **In 4-6 months**, with "As soon as possible" shown as superseded.
   - "Meter number" is **1ESY1161204937** and is not flagged. If it says "Spelled out in the conversation as …", the model got a digit wrong and the parser caught it.
   - "Customer's date of birth" is prefilled with the wife's date and has status "needs human".
   - Evidence labels read "Speaker 1 (consultant)".

## 2. Photo step (new call)

1. The same test visit runs nine photos through the live photo step. Step 1 should count to 9 of 9. The server log prints "Photo reading unavailable: …" if `photo_findings` fails; the strict check still works then.
2. Check on the Photos page: photo names are captions from the model, chips show what was read ("Screw-in fuses", "Wooden board").
3. Check the flags: "Review meter cabinet replacement" must appear from the old cabinet photo. Then *Import photos* with the corrugated roof (`Gemini_Generated_Image_…` index 25) and the half-timbered house (index 27): "Possible asbestos roof" and "Check heritage protection" must appear.
4. Run the scored version: `npm run evaluate:photos`. The last line now has `reading`: how many of our hand-labelled facts the model matched, and the misses. Paste the numbers into `PHOTO_EVALUATION.md`.

## 3. Evaluation with the model

```sh
npm run evaluate -- --model
```

The first suite scores the three Reonic transcripts on the full answer keys (79 checks). Put the result and the misses on a slide: this is the "how you know it works" part, including where it still fails.

## 4. Langfuse (bonus track)

Set `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY`, restart, load a test visit. In Langfuse:

1. Sessions: one session per visit with the photo and transcript calls.
2. Tags: `step:photo_observation`, `step:photo_findings`, `step:visit_transcript`.
3. After `npm run evaluate`: under Datasets → `site-visit-checklist` → Runs, a run `checklist-rules - <time>` with `field_accuracy` per visit and `avg_field_accuracy` for the run. The run link is printed in the terminal. Model calls from `npm run evaluate -- --model` appear as traces in a session `model-evaluation-<time>`. Details: `docs/LANGFUSE.md`.

For the one-minute Langfuse recording: open a failing check from the evaluation, find its visit session, open the transcript call, show the segment the model missed.

## 5. Address check

*Visit overview → Address check*: enter `Maximilianstraße 46, Augsburg`. Expected: "Listed building", Schaezler-Palais, D-7-61-000-649, and a high flag. The two public services were checked by hand on 12 December; the server-side call needs internet at the venue.

## 6. Voice

Unchanged on this branch. See `TEAM_HANDOFF.md` for the paid smoke test.
