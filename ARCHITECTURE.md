# Architecture

One Node process (`server.mjs`, no framework) serves a browser app of plain ES modules (`public/`). The checklist logic runs in the browser so a correction updates the checklist without a round trip; the server holds the API key and the model calls.

## Modules

| Module | Job |
|---|---|
| `server.mjs` | Static files (explicit `staticFiles` allowlist), challenge data from the zips, model calls with strict JSON schemas and retries, `--evaluate` CLI |
| `public/app.mjs` | App shell, routing by hash, record pages (Overview, Talk, Checklist, Photos, Handover), photo and transcript inputs, corrections |
| `public/visit.mjs` | Pipeline core: `flattenChecklist`, `review` (cross-check, fill, flags), `exportChecklist`, answer keys and `runSuite` |
| `public/transcript-rules.mjs`, `public/numbers.mjs` | Offline fact extraction; number and spoken-serial parsing in English and German |
| `public/photo-review.mjs`, `public/photo-labels.mjs` | Photo verdict rules (two agreeing checks, required markers); hand-written labels for the 48 challenge photos |
| `public/guide.mjs`, `public/home.mjs` | Guided consultant visit (Talk, Photos, Review); Home and the customer list |
| `public/customer.mjs`, `public/customer-agenda.mjs`, `customer-session.mjs` | Homeowner self check-in (typed or voice) |
| `opendata.mjs` | Address check: Bavarian monument register, OpenStreetMap neighbour distance |
| `public/i18n.mjs`, `public/auth.mjs` | EN/DE; prototype sign-in in the browser |
| `langfuse.mjs`, `rate-limit.mjs`, `meter-ocr.mjs` | Tracing, per-address limits for public endpoints, optional local OCR |

## Pipeline

```
photos ──► 1a sort (strict slot check, run twice) ─┐
       └─► 1b read (coded facts, slot suggestion) ─┤
       └─► quality (browser brightness/detail + model blur/glare/finger)
transcript / email / voice note ──► 2 extract facts (segment, speaker, basis, revises)
                                └─► verify numbers and spoken serials
address ──► open data hints
                         all ──► 3 cross-check ──► 4 fill (value, status, evidence, confidence) ──► flags, export, handover
correction / new photo / new message ──► back into 3
```

Each step has its own input, output and test. With a key, step 1a is `observePhoto`/`reviewPhoto`, 1b is `describePhoto`, 2 is `transcriptFacts` (all in `server.mjs`). Steps 3 and 4 are `review()` in `public/visit.mjs` in both modes.

## Evidence precedence

When candidates for one item disagree, the most direct source is shown first (`rank` in `public/visit.mjs`):

1. **Manual** correction or confirmation by the consultant (rank 4). It stays when new evidence arrives; the new evidence is offered as a suggestion.
2. **Photo** accepted by the slot check or a person (rank 3).
3. **Rule** on photo facts and **open data** (rank 2).
4. **Transcript** and email (rank 1). Within the conversation: a measurement or a document beats a statement, which beats an estimate (`basisRank`); a later correction supersedes the earlier answer, which stays visible as superseded.
5. **Map** hint (rank 0.5).

A model's reading of a photo ranks like the conversation, and is capped at 85 % confidence when nothing else supports it. Disagreeing definite sources make the item a `conflict` with one option per source. Confidence under 65 %, a hedged answer or personal data gives `needs human`. Signatures are never filled.

## Offline vs model path

| Step | No key | With `OPENAI_API_KEY` |
|---|---|---|
| Photo sorting and facts | Labels in `public/photo-labels.mjs`, matched by original challenge file name; unknown photos get only the browser quality check | Two strict checks plus a reading call per photo |
| Transcript facts | `public/transcript-rules.mjs` (English, fitted to the 3 Reonic transcripts) | `transcriptFacts`, any language |
| Recording to text | Local Faster Whisper if installed (`scripts/transcribe.py`), otherwise "not turned into text yet" | OpenAI transcription |
| Live voice, homeowner call | Not available | WebRTC with the realtime model |
| Cross-check, fill, flags, export | Same code | Same code |

The model path was built and tested against a local stand-in of the API (`tests/pipeline.test.mjs`), not against the live API on this branch.

## Security notes

- The server binds to `127.0.0.1` unless `BIND_HOST` is set. Request bodies are capped at 10 MB. Responses carry `X-Content-Type-Options: nosniff`.
- Static files are served only from the allowlist; the icon route accepts `[a-z0-9-]+.svg` only.
- Keys stay on the server. Live voice gets a short-lived session from `/api/realtime/session`, capped in time (`REONIC_REALTIME_SECONDS`) and by per-address and global limits (`rate-limit.mjs`); public homeowner endpoints are limited per address.
- With a key, photos and transcripts go to OpenAI; the address check sends the address to a public geocoder. Use both with the customer's consent.
- Sign-in is a prototype: PBKDF2 hashes in the browser's IndexedDB, session in localStorage, no server-side check. Anyone with the device can read the records.
- Model output is untrusted: every answer must match a strict schema and the allowed options; spoken numbers are re-parsed deterministically.
