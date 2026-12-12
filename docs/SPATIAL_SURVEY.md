# Spatial survey — agreed scope and implementation contract

The consultant prepares a schematic layout on a computer or tablet, then opens the same visit on a phone or iPad PWA. AI proposes rooms from an uploaded plan; a person can draw, move and resize rooms and must confirm the layout. Templates work without a plan. The layout is illustrative, not measured, and never establishes equipment locations automatically.

Each meter belongs to a room and a marked position. Each has a cabinet overview and a meter close-up showing literal serial, register 1.8.0 and reading together. Capture is quiet. The consultant explicitly starts the departure check; AI inspects each new photo, then the consultant verifies every photo and extracted value. A successful model check never completes a field on its own. No equipment replacement or safety decision is made.

Walking is a manually controlled room sequence, not indoor positioning or navigable-path optimisation. Walking a room and completing its device evidence are separate states. Skipped and unvisited rooms block completion. Offline collection works for visits opened and cached before going offline. Reopening the app online or pressing Sync uploads pending changes. AI inspection and final completion require connectivity. No background-upload guarantee is made.

## Module shape

The spatial workflow has a dedicated page and one versioned document. Conversation and Handover embed the existing conversation UI using same-origin messages tied to the survey id. The parent owns the spatial document and persists the embedded conversation, completed audio as data URLs and visual notes under `document.conversation`. The iframe stays mounted across spatial navigation so recording can continue. Standalone `/` visits keep their own state and are not migrated automatically.

- `public/survey-model.mjs`: pure document validation, room/device states and departure gate.
- `public/survey.mjs`: UI and local persistence; one current document and a dirty revision counter.
- `public/survey-scene.mjs`: disposable Three.js renderer; emits selections, never edits data.
- `survey-ai.mjs`: bounded structured model calls for plan proposals and two-pass photo review.
- `survey-store.mjs`: optimistic, idempotent snapshot persistence; local disk or private Supabase Storage plus Postgres metadata.
- `survey-routes.mjs`: HTTP validation, team access and API routing.

Document: `{schemaVersion, id, name, layoutConfirmed, floors, devices, checkRequested, completedAt}`. Floors own rooms. Devices reference a room and own photo evidence and human confirmations. Model results reference the immutable photo id they inspected. Local pending edits and cloud versions belong to the client envelope, not the domain document.

State: not captured → awaiting analysis → retake / needs confirmation → human confirmed. A replacement photo invalidates that photo's previous analysis and confirmation. Editing meter identity or position reopens its evidence confirmation. Spatial evidence edits reopen the completed checks; navigation, conversation saves and visit-detail changes preserve spatial completion. Completing requires confirmed layout, all rooms visited, at least one positioned device, unique confirmed serials, and every required photo analysed and confirmed. Full conversation checklist gaps remain visible in handover.

Cloud writes carry an expected version and stable save id. Conflicts are explicit; neither local work nor the remote copy is silently overwritten. Immutable attachments are stored by content hash; snapshots reference them in the same private bucket. Postgres holds the version and snapshot pointer. Uploaded-but-unpublished snapshots/assets can remain after a conflict and count against storage. Cleanup must retain every object referenced by a retained snapshot; automatic garbage collection is not implemented.

## Demo acceptance

1. Create two rooms and two meters, select a marker in 3D, and walk rooms manually.
2. Capture while offline, reload successfully, reconnect and synchronise without duplicate records.
3. A crop without serial requests a targeted retake. Clear replacement proposes literal serial and reading, but stays awaiting human confirmation.
4. Every required item and room must pass before completion. Replacing evidence reopens it.
5. A stale device cannot overwrite a newer cloud document. Export preserves local work before resolving a conflict.
6. Existing recording tests and offline evaluation still pass.

No paid model calls or cloud resources are provisioned by the automated tests. Deployment requires the user's Render/Supabase accounts and server-only credentials. A is the accepted architecture: existing JavaScript/Node, code-driven orchestration, no autonomous coordinator.
