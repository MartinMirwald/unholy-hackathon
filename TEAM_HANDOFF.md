> Earlier team note (voice and phone work). The current app is on `main`; start with `README.md`, `REQUIREMENTS.md` and `CLAUDE.md`. Open items here need a real phone and an OpenAI key.

# Site Visit Copilot team handoff

Start with the local recording demo. The shared voice smoke test needs one project API key in the private .env and fictional visit material.

## Person 1 · Voice reliability

- Run a 60-second paid session with REONIC_REALTIME_SECONDS set to 60. Verify audible playback, a consultant-queued question, and interruption when a participant starts talking.
- Verify leaving and the time limit end the upstream connection while the visit recorder stays active. Exercise rejected credentials, a dropped connection, and browser autoplay recovery.
- Preserve provenance after interruptions. Test a person repeating the copilot’s question and an interrupted answer so the final transcript preserves human speech and avoids treating assistant playback as a commitment.

Done when the team can reproduce the short test with final transcript evidence and connection cleanup. Main files are server.mjs, public/realtime.mjs, and the live event handling in public/app.mjs.

## Person 2 · Phone and photo capture

- Test iOS Safari and Android Chrome on a trusted HTTPS origin. Use a private connection so the paid server endpoint is reachable only by the team.
- Verify microphone permission, speaker output, phone lock and background behavior, and the live indicator and leave control across app tabs.
- On a phone, take or upload a site photo, review the quality warning, and attach a usable retake to the correct checklist slot.
- For the photo UI, track saving separately from analysis. A saved photo can be pending, require a retake, need confirmation, pass verification, or have a failed check. Retry the failed step for that photo. Retakes keep the original as context and use the original checklist slot as their target.
- On a real phone, speak before opening the guided camera, during capture, and while a glare-obscured meter photo is checked. Retake it with both the serial number and register 1.8.0 visible, then verify the slot, saved audio and transcript. Record the time from capture to save and from capture to the first review result.

Done when the team has a verified phone path for recording, live voice, and photo capture. Main files are public/app.mjs, public/realtime.mjs, and public/style.css.

## Person 3 · Evaluation and demo

- Keep a repeatable offline browser fixture for microphone, speech events, answer resolution, cancellation, and hangup. Start with npm run check, npm test, and npm run evaluate.
- Use a fictional visit with one unanswered checklist question and a sample meter cabinet photo. Record the end-to-end demo and note the actual usage of the paid smoke test.
- Check that each generated conversation expresses its expected answer key before scoring it. Report fixture, offline browser, and real-device outcomes with their test conditions.

Done when the team can show which answers and voice behaviors passed, where the prototype still fails, and how to replay the demo.
