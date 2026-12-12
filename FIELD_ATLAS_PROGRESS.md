# Field Atlas · CSEE × OpenAI Hackathon

2026-12-12 · Reonic site visit copilot

Field Atlas brings visit recording, room walkthrough, photo evidence and planner handover into one workspace. Open `/survey` for the integrated view. The legacy conversation workspace remains available at `/`.

| Area | Implemented features and UI changes |
| --- | --- |
| Visit workspace | One visit ID follows the conversation, layout, evidence and handover. The workspace lets consultants name the visit, add the property address or label, open local or synced visits, and export a backup. |
| Room preparation | Use a room template or upload a floor-plan image for AI suggestions. Review the schematic, draw or move rooms, edit their dimensions and confirmation status, and inspect the result in an interactive 3D view. |
| Walkthrough and meters | Move through rooms in order, mark each as visited or skipped, and pin each electricity meter to its room. A room can contain multiple meters, each with its own location and evidence. Departure status is visible on the plan. |
| Recording and live copilot | Start local recording with consent. The recorder stays mounted across survey tabs, and local recording continues after leaving the optional WebRTC session. The UI shows recording state, last heard and last asked text, and controls to queue or cancel a follow-up. An answered question drops from the queue. Human interruption cancels the Copilot turn and keeps the person's words in the transcript. |
| Meter photo feedback | Capture cabinet and meter close-ups separately. The review highlights glare, missing details and other reasons for a retake. The consultant confirms the serial and 1.8.0 reading against the photo. A replacement clears the old confirmation. Duplicate serial numbers block completion. |
| Roof evidence | A close-up can suggest tile shape and visible material, subject to consultant confirmation. Roof pitch uses a recorded plan or measurement source. |
| Screen and screenshot input | A selected desktop window previews locally. **Send frame and ask** sends one still image. Leaving releases the capture. Phones can use **Send screenshot**. |
| Checklist and handover | Transcript and photo evidence appear with the relevant checklist fields. Handover includes room and meter evidence, open planning questions and consultant commitments, with print/PDF and a homeowner follow-up draft. |
| Offline and sync | The PWA preserves capture and edits locally. The workspace syncs visit snapshots and attaches photo and audio files separately. It keeps local work available on upload failure or version conflict. |
| UI | The phone and tablet layout uses prominent blue actions, a light workspace and a section bar for Conversation, Spaces, Walkthrough, Departure Check and Handover. Room and meter states, the recording indicator and the photo-confirmation controls stay visible in their relevant views. |
| Evaluation support | The evaluation includes 13 labelled synthetic English and German cases alongside the earlier visit material. A tested English/German fuse-rating parser is available as a standalone utility. Langfuse can group enabled traces by visit. |

## Two-minute walkthrough

The walkthrough follows one fictional visit from recording consent to planner handover. It includes distinct synthetic voices and matching on-screen captions. A homeowner answers a queued question, then a glare-obscured image of the kitchen meter is replaced by a readable image of the same meter. The comparison shows the serial and 1.8.0 reading before the consultant approves them. The voice and vision responses in the walkthrough are simulated.

- [Team repository and PR #4](https://github.com/MartinMirwald/unholy-hackathon/pull/4)
- [Download the two-minute walkthrough](https://github.com/MartinMirwald/unholy-hackathon/raw/refs/heads/yujie/field-atlas/docs/media/field-atlas-demo.mp4)
- [Reproduce the walkthrough](docs/DEMO_FIELD_ATLAS.md)
