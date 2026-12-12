# Field Atlas deployment and demo

The implementation is in the existing repository. No cloud project, paid resource, public deployment or model call is created by these instructions automatically.

## Local preview

```sh
npm ci
npm start
```

Open `http://localhost:4173/survey`. Its Conversation and Handover tabs embed the conversation workflow under the same survey id. Conversation state and completed audio recordings are included in the survey document for sync and export; spatial photos are shown with their per-meter associations. Recording continues while switching tabs. The standalone `/` workspace remains available with its own active visit; existing standalone data is not migrated automatically.

The server defaults to `.data/surveys/` for durable local snapshots. This is a development fallback, not suitable for an ephemeral cloud host. In production mode the server refuses to sync until Supabase is configured. Browser-local edits stay in IndexedDB. They are not automatically backed up until sync succeeds; export a backup before clearing website data.

## Supabase (Free)

1. In your own Supabase account create a project, preferably in an EU region.
2. Run [supabase/survey.sql](../supabase/survey.sql) in its SQL editor. This creates the private `survey-snapshots` bucket, RLS-protected metadata table and compare-and-swap RPC. No anonymous table or bucket policies are required.
3. Copy the project URL and an existing **server-only Secret key** (`sb_secret_…`) into `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the deployment environment. Legacy JWT credentials remain supported through `SUPABASE_SERVICE_ROLE_KEY`. Never put either server key in frontend code or commit it. Modern secret keys use the `apikey` header, not a JWT bearer header; see [Supabase API key guidance](https://supabase.com/docs/guides/getting-started/api-keys).
4. Compressed image/audio attachments are stored separately under content hashes. Snapshots contain references; the client verifies and hydrates attachments before saving an offline copy. Each attachment data URI is limited to 27 MB. Postgres stores only version, name and the private object path. Each save publishes a new snapshot pointer atomically; stale versions conflict and retries are idempotent.
5. The free quota is shared by this project. There is no automated retention job. Do not remove a current snapshot, or any attachment referenced by a retained snapshot. Keep an exported local backup before manual cleanup.

## Render (start with Free)

The [render.yaml](../render.yaml) Blueprint configures one Node web service in Frankfurt with managed HTTPS. It uses `BIND_HOST=0.0.0.0` and the platform's `PORT`.

1. Make the reviewed branch available in a Git repository Render can access. No push is performed by this implementation.
2. In your Render account create a Blueprint from that repository and branch, or manually create a Node web service: build `npm ci --omit=dev`, start `npm start`, health path `/api/survey/config`.
3. Set these environment variables in Render's secret configuration:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `BIND_HOST` | `0.0.0.0` |
   | `SURVEY_ACCESS_PASSPHRASE` | A long, unique team passphrase |
   | `SUPABASE_URL` | Your project URL |
   | `SUPABASE_SECRET_KEY` | Existing backend Secret key (`sb_secret_…`); legacy JWTs can instead use `SUPABASE_SERVICE_ROLE_KEY` |
   | `REONIC_VISION_API_KEY` | A project API key with text/image model access |
   | `OPENAI_MODEL` | A vision-capable Responses model available to your project; the repository default is inherited |

4. Optional Langfuse: set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`; use `LANGFUSE_REDACT=1` for customer material. Survey model generations inherit the existing structured-call tracing. The spatial workflow does not start Realtime voice or local Whisper.
5. Open the HTTPS `/survey` link, unlock with the team passphrase, and test cloud sync. The shared passphrase is a demo access mechanism, not individual customer accounts. Production refuses unprotected API actions when it is absent.
6. The Free web service sleeps after inactivity and can take about a minute to wake. Open it before the pitch. A paid compute instance is optional and must be explicitly approved after checking current price, tax and the €10 total budget. No paid upgrade is included.

## Phone / iPad installation

1. Open the HTTPS `/survey` URL in Safari, add to the Home Screen and enable Open as Web App.
2. Launch **from that Home Screen icon**, unlock the workspace there, and open the synced visit while online. Safari and the installed app may have separate local state/session storage; do not assume a visit opened in Safari is already cached in the installed app.
3. Wait for “App ready for offline collection”. Open the visit and test airplane mode: take photos, change rooms, close/reopen the app, and verify the evidence persists.
4. Reconnect with the app open and press Sync now. Upload progress or errors appear in the header. Locking or closing the app is not a background upload guarantee.
5. Use the actual demo devices to test camera permissions, storage capacity and 3D touch gestures. Automated Chromium tests do not establish iOS camera or standalone-app reliability.

App shell assets are served locally, including Three.js, so offline use does not depend on a CDN. Increment `CACHE` in `public/survey-sw.mjs` when shipping changed shell assets. A new worker activates after the complete new shell is cached; refresh or relaunch the installed app to display the new interface. Visit records remain in a separate IndexedDB database.

## Five-minute demo

1. On a computer, create a survey, upload a PNG/JPEG/WebP plan, request **AI room proposal**, and adjust the rectangles. Alternatively choose **Use room template** or draw rooms manually. Confirm the schematic layout. PDF plans must first be exported as an image; native PDF recognition is not implemented.
2. Sync and choose **Open on another device**. On the phone/iPad, open that link online. Point out that this is a schematic, not measured indoor reconstruction.
3. Select a room, add two meters, place each pin and confirm its location. Walk room-by-room using manual controls. Skipped rooms remain outstanding; suggestions follow the editable room order, not physical indoor navigation.
4. Go offline and capture cabinet and meter photos. Show that capture is quiet and reload retains both. Reconnect and sync.
5. Open Departure check and explicitly start photo checks. Show a cropped serial generating a retake, replace it with a readable photo, rerun the check, then manually verify the literal serial and numeric reading. AI success alone must not complete the evidence.
6. Finish walking all rooms and confirming each meter's evidence. Complete the visit and sync. Export the JSON handover; it includes floor/room/device associations, source photos, model decisions, corrected values and human-confirmation timestamps.

An unconfigured or unavailable model leaves evidence pending. It never manufactures a successful demo result. Live photo/plan quality must be checked with the user's real API project; no measured accuracy is claimed for the new model prompts.

## Verification

```sh
npm run check
npm test
npm run test:e2e
env LANGFUSE_PUBLIC_KEY= LANGFUSE_SECRET_KEY= npm run evaluate
```

Browser tests use fake model results and no external network calls. They cover local persistence across offline reload, manual approval, replacement invalidation, multi-meter isolation, a successful completion and a stale write from a second browser context. SQL/RPC behaviour is covered by the adapter contract; it still needs a real Supabase smoke test after provisioning.

If devices conflict, both copies are preserved. Export the local backup, then deliberately choose whether to load the cloud copy. Automatic field-level merging and simultaneous offline editing by multiple consultants are outside this first version.
