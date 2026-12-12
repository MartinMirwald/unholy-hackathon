# Field Atlas — AI Site Survey Copilot

A web application for collecting room layouts, meter photos and conversations during an energy site survey. Consultants capture evidence on site, review AI suggestions and prepare a handover for planners.

The app runs on a Node.js server with a JavaScript frontend. The spatial workspace uses Three.js, IndexedDB and a service worker; optional integrations provide OpenAI analysis, Supabase persistence and Langfuse tracing.

## Contents

- [Quick start](#quick-start)
- [Workspaces](#workspaces)
- [Configuration](#configuration)
- [Local speech transcription](#local-speech-transcription)
- [Render and Supabase deployment](#render-and-supabase-deployment)
- [Tests and evaluation](#tests-and-evaluation)
- [Architecture and source map](#architecture-and-source-map)
- [Spatial API](#spatial-api)
- [Troubleshooting](#troubleshooting)
- [Scope and project background](#scope-and-project-background)

## Quick start

### Requirements

- Node.js 22 or later, with npm.
- A browser with JavaScript and IndexedDB enabled.
- The two tracked challenge ZIPs in `2026_12_11_munich_csse_Hackathon/`. Keep them in place: the server reads the checklist, example transcripts and photos from these archives at startup.

Python, cloud accounts and API keys are optional for the initial local preview.

```sh
git clone https://github.com/yujieyang0225-prog/ai-site-survey-copilot.git
cd ai-site-survey-copilot
npm ci
npm start
```

| URL | Workspace |
| --- | --- |
| [localhost:4173/survey](http://localhost:4173/survey) | Field Atlas: room layouts, 3D view, meter evidence and departure checks |
| [localhost:4173](http://localhost:4173) | Conversation workspace: recordings, checklist review and handover |

Without API keys, you can draw rooms, use a layout template, place meters, capture photos and explore the example conversation workflow. AI plan recognition, AI photo checks and live voice need the corresponding server configuration. Spatial evidence stays pending until a real photo check succeeds and a person confirms it.

The server binds to `127.0.0.1` by default. Stop it with `Ctrl+C`. Camera and microphone use on a physical phone requires HTTPS; use the deployed URL for device testing.

## Workspaces

### Spatial survey: `/survey`

1. Create a survey and add a floor. Use a room template, draw rooms manually, or upload a PNG, JPEG or WebP plan. With vision configured, **AI room proposal** suggests editable room rectangles.
2. Adjust and confirm the schematic layout. Use the rotatable 3D view to inspect rooms and select meter markers.
3. Add each electricity meter to its room, mark its position and confirm the location. Walk through the rooms using the manual controls.
4. Capture a cabinet overview and a meter close-up for each meter. The close-up must show the serial number, register **1.8.0** and its reading together.
5. Open **Departure check** and start the photo checks while online. Retake rejected photos, then inspect and confirm each accepted photo and the literal meter values yourself.
6. Complete the visit once the layout, room walkthroughs, meter positions and required evidence are confirmed. Sync it or export a JSON handover.

Replacing a photo invalidates its previous review and confirmation. Editing a completed survey reopens it. A successful AI check alone never completes the visit.

#### Offline collection and device transfer

The browser saves surveys in IndexedDB. Open the app and the intended visit online before going offline, and wait for the **App ready for offline collection** message. You can then collect evidence and reopen the cached app without connectivity. AI checks and the completion action require an online connection.

Keep the app open when reconnecting so pending changes can sync, or use **Sync now**. Closing or locking the device does not guarantee a background upload. Export a backup before clearing browser storage.

For another device, sync first and use **Open on another device**. That device must open the visit online and unlock the workspace if access protection is configured. Sync uses Supabase when configured; in local development it uses snapshots under `.data/surveys/` on the Node.js host.

For phone installation and an end-to-end walkthrough, see [deployment and device testing](docs/SPATIAL_DEPLOYMENT.md).

### Conversation and checklist: `/`

Use the example visit, create a blank visit, or import a Reonic JSON transcript or a plain-text transcript from **Conversation**.

- **Planner summary** and **Checklist** show extracted information, missing evidence and conflicts. Consultant corrections override automatic suggestions while preserving the disagreement for review.
- **Photos** supports evidence assignment, retake guidance and human confirmation of suggested readings.
- **Conversation** records or imports audio. Transcription uses the local Python engine when configured, otherwise the OpenAI transcription path when `OPENAI_API_KEY` is available.
- **Live copilot** can queue a checklist question for the next pause. **Join with WebRTC** connects live voice when a Realtime key is configured. **Hands-free follow-ups** is optional; leave the live session explicitly when finished.
- **Handover** provides planner and homeowner output, including English and German views. Source transcript quotes retain their original language.
- **Evaluation** runs the example checklist evaluation.

When opened from Field Atlas, the embedded conversation workspace shares the survey id and stores its conversation, completed recordings and visual notes inside the survey document for sync and export. Recording can continue while switching between spatial navigation and handover. The standalone `/` workspace retains its own active visit; existing standalone visits are not migrated automatically.

**Visual copilot** previews a selected screen locally. Sending a frame or selecting a screenshot sends one still image and your question to the configured vision model; it does not stream the screen to AI. Leaving the live session releases screen capture. Browser support for window capture varies; use screenshot upload when capture is unavailable.

## Configuration

Create a private `.env` file next to `server.mjs`, or set environment variables on the host. The server loads this file at startup; restart after changing it. Variables already set in the process environment take precedence.

`.env`, `.venv/`, `.data/` and `node_modules/` are ignored by Git. Keep API keys and the Supabase service-role key on the server.

### Server and storage

| Variable | Default / purpose |
| --- | --- |
| `PORT` | `4173`; HTTP port. Render supplies its own value. |
| `BIND_HOST` | `127.0.0.1`; set to `0.0.0.0` on Render. |
| `NODE_ENV` | Set to `production` on the deployed service to enforce access and cloud-storage requirements. |
| `SURVEY_ACCESS_PASSPHRASE` | Shared workspace passphrase. Required in production; optional for local development. |
| `SURVEY_DATA_DIR` | `.data/surveys/`; local snapshot directory when Supabase is not configured. |
| `SUPABASE_URL` | Supabase project URL. Set together with the service-role key to enable cloud storage. |
| `SUPABASE_SECRET_KEY` | Recommended server-only `sb_secret_…` credential for private Storage and the survey metadata RPC. Legacy JWTs remain supported through `SUPABASE_SERVICE_ROLE_KEY`. |

In production, protected API actions require a configured workspace passphrase. Survey sync also requires Supabase; it refuses to save to the deployment's temporary filesystem.

### AI features

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Enables the conversation extraction pipeline and acts as a fallback key for vision and live voice. Also enables cloud transcription when no local Python engine is selected. |
| `REONIC_VISION_API_KEY` | Dedicated key for photo analysis and spatial plan proposals. Takes precedence over `OPENAI_API_KEY` for vision. |
| `OPENAI_MODEL` | Text/vision model used by structured analysis. Set a model available to your API project that supports the required image inputs and structured output. |
| `REONIC_REALTIME_API_KEY` | Dedicated live voice key; falls back to `OPENAI_API_KEY`. |
| `REONIC_VISION_USE_REALTIME_KEY` | Set to `1` to allow vision to use the Realtime key when neither a dedicated vision key nor `OPENAI_API_KEY` is set. |
| `REONIC_REALTIME_MODEL` | Model used for WebRTC live voice. |
| `REONIC_REALTIME_SECONDS` | Live session limit; defaults to `180` seconds and is clamped to 30–1800 seconds. |
| `OPENAI_TRANSCRIPTION_MODEL` | Model used for OpenAI audio transcription. |

For example, to enable only vision, add your actual key and a compatible model to `.env`:

```dotenv
REONIC_VISION_API_KEY=replace-with-your-api-key
OPENAI_MODEL=replace-with-a-compatible-model-id
```

With AI configured, requested analysis sends the relevant photos or transcript to OpenAI. A photo review makes an initial model call and a second verification call when the first finds enough evidence. WebRTC streams live audio while connected. The session time limit is not an account spending cap.

### Langfuse tracing

Tracing is optional. Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and `LANGFUSE_BASE_URL` for your Langfuse project. Without both keys, tracing stays off.

Traces can contain photos, transcripts and meter readings. Set `LANGFUSE_REDACT=1` to mask these fields before export. See [Langfuse setup, scores and dataset runs](docs/LANGFUSE.md) for configuration and the available observations.

## Local speech transcription

The optional Faster Whisper engine runs on the machine hosting Node.js. The warm-up downloads the model once; subsequent transcription uses the cached model. This setup applies to the conversation workspace, not spatial photo checks or WebRTC live voice.

### macOS / Linux

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-transcription.txt
.venv/bin/python scripts/transcribe.py --warmup
npm start
```

### Windows PowerShell

```powershell
py -3.13 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-transcription.txt
.venv\Scripts\python.exe scripts\transcribe.py --warmup
npm start
```

The server detects `.venv/bin/python` or `.venv\Scripts\python.exe`. To use another environment, set `REONIC_WHISPER_PYTHON` to its Python executable. `REONIC_WHISPER_MODEL` defaults to `base`; if you change it, use the same value during warm-up and when running the server.

Stop a recording to transcribe it, or use **Conversation → Import recording**. Local transcripts include timestamps and leave speakers unidentified. If the selected local engine fails, fix that environment and retry; the request does not automatically retry through OpenAI.

## Render and Supabase deployment

The repository includes a [Render Blueprint](render.yaml) and [Supabase SQL setup](supabase/survey.sql). Creating the cloud resources and adding credentials are separate setup steps.

1. Create a Supabase project and run `supabase/survey.sql` in its SQL editor. The script creates the private `survey-snapshots` bucket, the RLS-protected `survey_visits` table and the `save_survey` RPC.
2. In Render, create a Blueprint from this repository's `main` branch. The Blueprint defines a Node.js web service named `ai-site-survey-copilot`, with build command `npm ci --omit=dev`, start command `npm start` and health path `/api/survey/config`.
3. Supply `SURVEY_ACCESS_PASSPHRASE`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `OPENAI_API_KEY` in Render's environment settings. The OpenAI key enables text, vision and realtime; separate `REONIC_VISION_API_KEY` / `REONIC_REALTIME_API_KEY` overrides are optional. Set `OPENAI_MODEL` to a compatible model available to your project. The Blueprint already sets `NODE_ENV=production`, `BIND_HOST=0.0.0.0` and Node.js 22.
4. Deploy and open `https://<your-render-host>/survey`. Unlock the workspace, create a survey and verify that **Sync now** succeeds.
5. Open the shared visit on a second device, then test offline capture and reconnection on the actual target phone or tablet.

The health endpoint reports configuration state; an HTTP 200 by itself does not prove database access or a successful model call. Verify an actual save/load and photo check after setup.

Supabase Storage holds immutable JSON snapshots and separate content-addressed photo/audio attachments. Snapshots reference attachments by hash; clients verify and restore them for offline use. Each attachment is limited to a 27 MB data URI. Postgres stores the current version and snapshot pointer. Stale writes return a conflict instead of silently overwriting newer work. Export local changes before choosing whether to load the cloud copy. Historical snapshots and orphan attachments are not automatically cleaned up; retain every attachment referenced by a snapshot you keep.

See [the release acceptance report](docs/RELEASE_ACCEPTANCE.md) for implemented fixes, actual API evidence, mocked checks, the repeatable two-minute demo and remaining device/deployment gates. It explicitly distinguishes a controlled pilot from production acceptance.

See [the deployment guide](docs/SPATIAL_DEPLOYMENT.md) for detailed setup, PWA installation and a five-minute demo.

## Tests and evaluation

After `npm ci`, run:

```sh
npm run check
npm test
npx playwright install chromium
npm run test:e2e
```

| Command | Coverage / behavior |
| --- | --- |
| `npm run check` | Syntax-checks repository `.mjs` files. |
| `npm test` | Runs Node.js tests for checklist rules, number parsing, photo review, tracing, survey validation and storage contracts. |
| `npm run test:e2e` | Runs Chromium tests for conversation/live voice and spatial survey workflows, including offline reload and sync conflicts. |
| `npm run evaluate` | Runs deterministic checklist evaluation against scripted, hand-written and Reonic example visits. With Langfuse credentials, also exports a dataset run. |
| `npm run evaluate -- --model` | Uses model-generated transcripts for checklist evaluation; makes paid API calls. |
| `npm run evaluate:photos` | Sends challenge photos to the running server's conversation photo-analysis endpoint; makes paid API calls when vision is enabled. |

Playwright starts its own server on port `4199`; override with `E2E_PORT` if needed. It supplies a fake microphone, stubs model interactions and blanks cloud credentials, so browser tests do not require API keys or call paid APIs. The initial Chromium installation requires a download.

To run checklist evaluation without exporting to Langfuse, temporarily leave both Langfuse keys unset or blank. On macOS/Linux, an explicit one-command override is:

```sh
LANGFUSE_PUBLIC_KEY= LANGFUSE_SECRET_KEY= npm run evaluate
```

For a smaller online photo evaluation against an unprotected local development server:

```sh
npm run evaluate:photos -- --ids 2,11,19,20,35
```

Use `--url http://localhost:4173` to select the server. The script does not authenticate to a passphrase-protected deployment. It evaluates the conversation photo endpoint, not the spatial departure workflow.

Automated tests use controlled model responses and storage adapters. They do not establish real-model accuracy, a working Supabase deployment or iOS camera/PWA reliability.

**Synthetic evaluation cases:** `public/synthetic-cases.mjs` adds invented German and English transcripts, labelled `synthetic: true`, paired with labelled challenge photos. `npm run evaluate` reports them separately from real visits. See [the data collection checklist](docs/EVAL_DATA_WANTED.md) for the real evidence still needed.

## Architecture and source map

```mermaid
flowchart LR
    Browser[Browser / installed PWA] --> Node[Node.js HTTP server]
    Browser --> Local[IndexedDB and cached app shell]
    Node --> AI[OpenAI analysis and transcription]
    Node --> Storage[Supabase private Storage]
    Node --> DB[Postgres metadata and save RPC]
    Node --> Tracing[Optional Langfuse tracing]
    Browser --> Voice[OpenAI Realtime via WebRTC]
```

Node.js mediates AI analysis and storage access. The conversation live voice connection uses WebRTC after session setup through the server. Spatial surveys use versioned documents, local pending edits and optimistic cloud writes; the 3D view renders the schematic without owning survey state.

| Path | Responsibility |
| --- | --- |
| `server.mjs` | HTTP server, static assets, conversation APIs and integration setup |
| `public/survey.mjs` | Spatial UI, IndexedDB, capture and sync |
| `public/survey-model.mjs` | Survey validation, evidence confirmation and departure requirements |
| `public/survey-scene.mjs` | Three.js room and device rendering |
| `public/survey-sw.mjs` | Offline app-shell caching; update its cache version when shipping changed shell assets |
| `survey-routes.mjs` | Spatial endpoints, request validation and workspace access |
| `survey-ai.mjs` | Structured plan proposals and two-pass photo review |
| `survey-store.mjs` | Local snapshots and Supabase versioned persistence |
| `public/app.mjs`, `public/visit.mjs` | Conversation UI, checklist state and rules |
| `public/realtime.mjs`, `public/screen-share.mjs` | Browser live voice and explicit still-image questions |
| `public/photo-review.mjs`, `public/numbers.mjs` | Photo decisions and German/English number parsing |
| `langfuse.mjs` | Optional tracing, usage reporting and redaction |
| `tests/`, `e2e/` | Node.js and Playwright tests |
| `supabase/survey.sql`, `render.yaml` | Cloud schema and deployment configuration |

See [spatial scope and module contracts](docs/SPATIAL_SURVEY.md) for the document model and state transitions.

## Spatial API

Spatial endpoints use JSON. Protected endpoints require the workspace session cookie when a passphrase is configured. Obtain it by posting `{"passphrase":"your-passphrase"}` to `/api/survey/access` and retain the returned cookie.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/survey/config` | Public feature, access and storage configuration |
| `POST` | `/api/survey/access` | Unlock the workspace and set a session cookie |
| `POST` | `/api/survey/plan` | Propose rooms from `{ "image": "data:image/...;base64,..." }` |
| `POST` | `/api/survey/ask-image` | Answer a question about `{ "image": "data:image/...;base64,...", "question": "What needs a retake?" }` |
| `POST` | `/api/survey/inspect` | Review `{ "image": "data:image/...;base64,...", "kind": "meter" }`; kind may also be `cabinet` |
| `GET` | `/api/survey/visits/:id` | Load a saved survey envelope |
| `PUT` | `/api/survey/visits/:id` | Save `{ "document": ..., "expectedVersion": 0, "saveId": "unique-save-id" }` |

Use `expectedVersion: 0` for a new survey and the last loaded/saved version for subsequent writes. Keep the same `saveId` and payload when retrying one save operation; generate a new ID for the next edit. A stale version produces HTTP `409`; preserve the local document before resolving the conflict.

Images must be JPEG, PNG or WebP data URLs. Invalid input returns an error, missing workspace access returns `401`, and unavailable required configuration can return `503`. The validation and response contracts are implemented in [survey-routes.mjs](survey-routes.mjs).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Startup fails while opening a ZIP | Restore the two tracked archives under `2026_12_11_munich_csse_Hackathon/`; do not extract and remove them. |
| Port already in use | Stop the other server or change `PORT`. Use `E2E_PORT` for the test server. |
| Plan/photo check unavailable | Configure a vision key and a compatible `OPENAI_MODEL`, restart the server and retry online. Saved photos remain pending. |
| API returns `401` | Open `/survey` and unlock the workspace. In production, check that `SURVEY_ACCESS_PASSPHRASE` is set. |
| Production sync returns `503` | Set both Supabase variables and run the SQL setup; local disk persistence is disabled for production sync. |
| Cloud storage request fails | Verify the project URL, server service-role credential, bucket, table and RPC. Test a real save/load. |
| Cloud conflict | Export local work, then choose deliberately whether to load the newer cloud copy. Automatic field-level merging is not implemented. |
| Local transcription fails | Install the Python requirements, warm up the selected model and check the server's Python path. Restart after configuration changes. |
| Camera/microphone blocked on phone | Use HTTPS and check browser permissions. A LAN HTTP address is insufficient for device testing. |
| Offline visit or latest UI is missing | Open and cache the visit online first. Refresh/relaunch after a service-worker update. Safari and an installed iOS app may keep separate local state. |
| Playwright cannot launch Chromium | Run `npx playwright install chromium`; Linux CI can install system dependencies with `npx playwright install --with-deps chromium`. |

## Scope and project background

This is a prototype. Room layouts are schematic; walkthroughs use manual room controls. The app does not perform measured 3D reconstruction, indoor positioning or electrical safety certification. Spatial completion requires human verification, and workspace access currently uses a shared passphrase rather than individual customer accounts.

The project builds on the [team's Reonic hackathon repository](https://github.com/MartinMirwald/unholy-hackathon), retaining its Git history, conversation workflow and challenge resources. This repository continues that work under the Field Atlas name. Existing `REONIC_*` environment variable names are retained for compatibility.
