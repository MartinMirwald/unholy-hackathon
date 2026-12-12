# Field Atlas two-minute demo

The previous recording had only a video stream. Its mocked WebRTC events provided captions but produced no sound. Its two meter images did not show a consistent serial, and the mock accepted a photo based on request order. The updated walkthrough pairs labelled browser screenshots with separately synthesized speech. The browser test drives the same consent, queue, capture, retake and handover interactions used by the app.

Both meter images come from one fictional meter fixture. The first image obscures the display with glare. The second shows the same serial and the full reading. The simulated vision handler checks the hash of the actual uploaded image, so an unexpected image cannot receive the fixture's positive result. The walkthrough includes a side-by-side comparison and shows the app's own review and confirmation states.

Run this from the project on macOS with the Playwright Chromium browser installed, the system voices Samantha, Daniel, Karen and Moira, and FFmpeg with FFprobe. The test uses local fixtures and needs no API keys.

```sh
DEMO_CHAPTER_DIR=/tmp/field-atlas-demo npm run test:e2e -- --grep 'judge flow'
node scripts/render-demo.mjs /tmp/field-atlas-demo /tmp/field-atlas-demo.mp4
```

The renderer checks the duration and both media streams. The result is an edited walkthrough of actual browser states with synthetic voiceover and scripted vision output. The simulated flow in ordinary CI runs without generating audio or video.
