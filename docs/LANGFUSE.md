# Langfuse observability and evals

The copilot sends traces, scores and evaluation runs to [Langfuse](https://langfuse.com) through the
official JS/TS SDK (`@langfuse/tracing`, `@langfuse/otel`, `@langfuse/client` 6.x) on OpenTelemetry.
It is optional: without Langfuse keys nothing is initialised, and the app, `npm test` and
`npm run evaluate` run offline exactly as before.

## Setup

Add these lines to the private `.env` next to `server.mjs` (it is gitignored), then restart:

```
LANGFUSE_PUBLIC_KEY=pk-lf-...
LANGFUSE_SECRET_KEY=sk-lf-...
LANGFUSE_BASE_URL=https://cloud.langfuse.com
```

Use `https://us.cloud.langfuse.com` for a US project. The older `LANGFUSE_HOST` still works.
Optional:

- `LANGFUSE_TRACING_ENVIRONMENT`: defaults to `development` (`production` when `NODE_ENV=production`).
- `LANGFUSE_REDACT=1`: masks photos, transcript text, live-voice text and meter readings before
  export, and drops score comments. Use it for real customer data.

The server prints `(Langfuse tracing on)` on start when the keys are picked up.

## What is traced

Every visit is a Langfuse **session**: the browser sends its visit id as `X-Visit-Id`, so all
traces of one site visit sit together under Sessions. Each request that calls a model is one trace:

| Trace | Observations (type) | What it answers |
| --- | --- | --- |
| `review-photo` | `classify-photo` (generation), `verify-photo` (generation, only when the first pass looks usable), `check-photo-evidence` (guardrail) | What did the model see, did the independent second pass agree, why was the photo accepted or sent back? |
| `extract-checklist-facts` | `extract-transcript-facts` (generation), `apply-checklist-rules` (chain) | Which facts came out of the conversation and which checklist rules they triggered |
| `transcribe-visit-audio` | generation | Cost and latency of a recorded visit transcription |
| `start-live-voice`, `end-live-voice` | span, event | When a live voice session started and ended |
| `ask-live-question`, `transcribe-live-speech` | generation | Each Realtime turn, reported by the browser with its token usage (the audio goes browser to OpenAI directly) |
| `simulate-visit-transcripts` | generation | `npm run evaluate -- --model`, grouped in a `model-evaluation-*` session |

Generations carry the model name and token usage, so Langfuse computes cost per call, per trace and
per session.

## Scores

Computed in code, no extra model calls:

| Score | Type | On | Meaning |
| --- | --- | --- | --- |
| `photo_review_outcome` | categorical | `review-photo` | `accepted`, `confirm` or `retake` |
| `photo_matches_requested_slot` | boolean | `review-photo` | The first pass saw the subject the consultant asked for |
| `verifier_agrees` | boolean | `review-photo` | The second pass confirmed the first; 0 is a caught failure |
| `readings_dropped_by_verifier` | numeric | `review-photo` | Readings (fuse type, board, 1.8.0) the second pass did not confirm |
| `reading_confidence` | numeric | `review-photo` | Confidence of each reading that survived |
| `facts_extracted`, `mean_fact_confidence`, `low_confidence_facts` | numeric | `extract-checklist-facts` | Size and certainty of the extraction |
| `rules_fired`, `evidence_conflicts` | numeric | `extract-checklist-facts` | Checklist actions raised and contradictory answers |
| `live_question_completed` | boolean | `ask-live-question` | The Realtime turn finished |

Sent by the browser when the consultant acts on a suggestion (user feedback):

| Score | Meaning |
| --- | --- |
| `photo_reading_corrected` | The consultant changed or cleared a value the photo model suggested |
| `photo_slot_overridden` | The consultant put the photo in a different checklist slot than the model |

## Dataset runs from `npm run evaluate`

With keys present, `npm run evaluate` also upserts the 29 evaluation visits (24 scripted, 4
hand-written, 1 real Reonic transcript) into the dataset `site-visit-checklist` and records a run
`checklist-rules - <timestamp>`. Each item gets `field_accuracy` and `confident_wrong_answers`, the
run gets `avg_field_accuracy`. Compare runs under Datasets → `site-visit-checklist` → Runs. The JSON
on stdout is unchanged; the run link is printed on stderr.

## Online LLM-as-a-judge evaluators

Set these up in the Langfuse UI under Evaluation → LLM-as-a-Judge → Create evaluator. They need the
content to be captured, so they do not work with `LANGFUSE_REDACT=1`. Add an LLM connection (an
OpenAI key) in project settings first.

1. **`fact_grounded`** (boolean). Target: observations named `extract-transcript-facts`.
   Map `{{input}}` to the observation input and `{{output}}` to its output. Prompt:
   "The input holds a site-visit transcript as numbered segments. The output lists extracted facts,
   each with the segment index that supports it. Return 1 if every fact's value is stated or clearly
   implied by its cited segment, 0 if any fact is unsupported or cites the wrong segment. Explain
   which fact fails."
2. **`one_clear_question`** (boolean). Target: observations named `ask-live-question`.
   Prompt: "The output is what a voice copilot said to a homeowner during a site visit. Return 1 if
   it asks exactly one short question that matches the instruction in the input, and makes no
   promise, price, or safety judgement. Otherwise 0, with the reason."
3. **`photo_verdict_reasonable`** (boolean). Target: observations named `check-photo-evidence`.
   Prompt: "Given the planner decision and the verifier's observation in the input, and the final
   status in the output, return 1 if the final status follows from the evidence (accepted only when
   both passes agree on the subject and all required markers), else 0."

Start each evaluator with a sampling rate of 100 % on new traces, check 10 to 20 results by hand,
and adjust the prompt before trusting the score. Name scores after what they measure, as above.
