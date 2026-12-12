# CLAUDE.md

Notes for an AI code reviewer. Read `REQUIREMENTS.md` for the requirement-by-requirement map and `ARCHITECTURE.md` for the design.

## What this is

Reonic "Site Visit Copilot" (CSEE x OpenAI Hackathon, Munich, December 2026). Unsorted site-visit photos, a meeting transcript (or a recording, or an email) and a Reonic checklist go in. The filled checklist comes out: value, status (`filled`, `missing`, `conflict`, `needs human`), evidence and confidence per item, plus flags for the planner. Signatures stay empty. The brief is `2026_12_11_munich_csse_Hackathon/CONTEXT.md`.

## Run

```sh
npm ci
npm start                       # http://localhost:4173 (PORT and BIND_HOST override)
```

Node 22 or later. No build step, no framework: plain ES modules served by `server.mjs`. Without `OPENAI_API_KEY` everything runs on local rules and hand-written photo labels. With a key (in `.env` or the environment) the same buttons call the model.

In the browser: Home → **See a demo** → **Visit 1** (no sign-in). Signed-in flows: **I'm the consultant** or **I'm the homeowner** → **Use demo account** (password `reonic-demo`).

## Test with no key

```sh
npm test                        # node --test, unit and pipeline tests, API replaced by a local stand-in
npm run check                   # node --check on every .mjs file
npm run evaluate                # answer-key suites, prints every miss as JSON
npx playwright install chromium && npm run test:e2e   # browser tests, own server on port 4199, blank keys
```

None of these make a paid call. `npm run evaluate -- --model` and `npm run evaluate:photos` do need a key.

## Data flow in 10 lines

1. `server.mjs` loads the challenge checklist and photos from the zips in `2026_12_11_munich_csse_Hackathon/` and serves `/api/bootstrap`.
2. The browser (`public/app.mjs`) flattens the checklist (`flattenChecklist`, `public/visit.mjs`).
3. A photo goes to `/api/analyze-photo`: a strict slot check runs twice (`observePhoto`, `reviewPhoto`) and a reading step returns coded facts (`describePhoto`). Offline, `public/photo-labels.mjs` stands in, keyed by the original file name.
4. The browser adds its own brightness and detail check (`photoData`).
5. Transcript segments go to `/api/analyze-transcript` (`transcriptFacts`), or offline to `public/transcript-rules.mjs`. Each fact carries segment, speaker, basis and whether it revises an earlier one.
6. Deterministic parsers verify numbers and spoken meter serials (`public/numbers.mjs`, `spokenSerial`).
7. `review()` in `public/visit.mjs` cross-checks every candidate by source precedence and fills each item with value, status, evidence, confidence.
8. The same function raises the flags (`result.actions`): cabinet, asbestos, main fuse, tank, distance, access, missing uploads, meter mismatch.
9. A correction, a new photo or a new email changes `state` and `review()` runs again; changed fields are marked.
10. `exportChecklist()` writes the JSON format from the brief; Handover drafts the homeowner email.

## Where each requirement lives

| Requirement | Code |
|---|---|
| Checklist tree, conditional items, any checklist | `flattenChecklist`, `review` in `public/visit.mjs`; `examples/checklist.electrical.en.json` |
| Photo sorting into slots | `observePhoto`, `reviewPhoto` in `server.mjs`; `public/photo-review.mjs` |
| Photo facts (cabinet, asbestos, tile, meter) | `describePhoto` in `server.mjs`; `photoFindings` in `public/photo-review.mjs` |
| Transcript facts | `transcriptFacts` in `server.mjs`; `public/transcript-rules.mjs` offline |
| Cross-check, status, confidence, flags | `review` in `public/visit.mjs` |
| Export format | `exportChecklist` in `public/visit.mjs` |
| Corrections and updates | `state.edits`, `changed` in `public/app.mjs` |
| Guided consultant flow | `public/guide.mjs` |
| Homeowner self check-in | `public/customer.mjs`, `public/customer-agenda.mjs`, `customerTurn` in `server.mjs`, `customer-session.mjs` |
| Email as a source | `showMessageForm` in `public/app.mjs` |
| Address check (open data) | `opendata.mjs` |
| Test suites and answer keys | `reonicCases`, `runSuite` in `public/visit.mjs`; `public/synthetic-cases.mjs`; `modelSuite` in `server.mjs` |
| Languages | `public/i18n.mjs` (`t`, `setLanguage`) |
| Prototype sign-in | `public/auth.mjs` |

`/survey` (Field Atlas, `survey-*.mjs`, `public/survey*.mjs`) is a separate spatial workspace by the team. It is outside the brief.

## Conventions

- Plain ES modules in the browser and on the server; HTML is built as strings, so data values go through `escape` (check this in every new template).
- `server.mjs` serves an explicit allowlist (`staticFiles`). A new module under `public/` needs an entry there; `tests/static-files.test.mjs` walks the import graph and fails otherwise. `public/survey-sw.mjs` no longer caches anything (it retires old offline installs). If a module still fails to load in the browser, `public/load-guard.js` shows "The app could not load" with a Reload button (a file of its own: `index.html` is served with `script-src 'self'`, so no inline scripts or `on*=` attributes).
- UI strings go through `public/i18n.mjs` (`t`) or `bilingual(en, de)` in `public/visit.mjs`. Checklist values stay the canonical English options. Known English leftovers in German mode are listed in README "Sign in and languages".
- Photo and transcript model calls use strict JSON schema output. `tests/pipeline.test.mjs` validates each schema; change the schema and the stand-in together.
- A rule never fills a field without evidence. Hidden or unreadable means `missing` or `needs human`, never a guess.
- No em dashes in docs or UI text.

## Deliberately not done

- No server-side accounts for the main app: accounts and the open visit live in the browser (IndexedDB, localStorage). Sign-in is a demo of the flow, not security. Customer records are kept in the browser first and, when the server can keep them (`customerSync` in `/api/bootstrap`: Supabase, or a non-production server's own folder), also saved online (`public/customer-sync.mjs`, `survey-routes.mjs`) with the owner's id. The online list is filtered by owner in the browser only; the server does not check who asks.
- Nothing is sent to the homeowner automatically; the email is a draft.
- No native app; camera and microphone on a real phone need HTTPS.
- Offline rules are English and fitted to the three Reonic transcripts; German conversations need the model.
- The model path (vision, transcript extraction, live voice, Langfuse) was tested against local stand-ins, not the live API, on this branch. See `docs/VERIFY_WITH_KEY.md`.
