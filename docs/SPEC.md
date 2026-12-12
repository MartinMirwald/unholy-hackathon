# Spec: what the challenge asks for, what the team wanted, what exists

One merged list from the Reonic brief (CONTEXT.md, one-pager, deck) and the team's separate idea notes. Status as of the integration branch.

Legend: **Done** = built and covered by a test. **Done, verify with key** = built and tested against a local stand-in, not yet against the live API. **Open** = not built.

## 1. Minimum result (the brief)

| # | Requirement | Status | Where to see it |
|---|---|---|---|
| M1 | Fill the example checklist from photos and a transcript: radio, checkbox, free text, photos in the right slots | Done (rules and labels offline; model path verify with key) | Checklist page, Photos page (upload slots) |
| M2 | Signatures stay empty | Done | "Left empty: a person signs", `value: null` in the export |
| M3 | Evidence for every answer: which photo, which transcript segment | Done | Every checklist item: photo thumbnail or quote with speaker and time |
| M4 | Status per item: filled, missing, conflict, needs human | Done | Status pill, filter chips, export |
| M5 | Confidence (recommended) | Done | Per item, plus a calibration chart on the Evaluation page |
| M6 | Flags: missing photos and info, conflicts, easy-to-overlook issues (old meter cabinet, asbestos) | Done | "Before you leave" on the visit page, handover |
| M7 | Correct a field or add a photo and the checklist updates | Done | "Correct answer", "Confirm answer", one-tap conflict options, add photo from an item, "updated" markers |
| M8 | A pipeline in separate steps, not one giant prompt | Done | README, pipeline panel on the visit page |
| M9 | Own test cases: photos, transcript and the expected checklist | Done | Evaluation page, `npm run evaluate`, answer keys in `reonicCases` |

## 2. Stretch goals (the brief)

| # | Stretch goal | Status |
|---|---|---|
| S1 | Photo quality check: blur, reflections, fingers | Done. Browser check for dark and low detail, model codes for blur, glare, finger, cropped. Fills the checklist's own "Photo quality check" item |
| S2 | Voice notes on site with speech-to-text | Done. Recording with local Faster Whisper or OpenAI, live captions, live voice copilot over WebRTC |
| S3 | More sources such as emails | Done. "Add email or message"; plus the Bavarian monument register for the heritage question |
| S4 | Ask the homeowner for what is missing | Done as a draft email in English and German. Nothing is sent automatically |
| S5 | Any checklist built from the same blocks | Done. Import a checklist JSON or try the electrical pre-check; `conditionalAction` is respected |

## 3. Domain tips (the brief) as rules

| Tip | Rule | Status |
|---|---|---|
| Old meter cabinet: wooden board, screw-in fuses | Photo fact → "replacement: Yes", high flag, quoted cost from the conversation when the consultant named one | Done |
| Main fuse often behind a closed cover | "Not visible" is never guessed. Flag "confirm the main fuse rating" when the box is documented without a rating | Done |
| Corrugated fibre cement may contain asbestos | High flag; names the year of construction against the 1993 ban when known | Done |
| Roof obstacles | From the photo reading: chimney, skylight, dormer, dish, tree shading → planner flag | Done, verify with key |
| Existing PV, solar thermal, wallbox | From conversation or photo → planner flag | Done |
| Heat pump: distance to neighbours | Measured value beats the guess; under 5 m → flag | Done |
| No hot water tank | Heat pump mentioned and only an instantaneous heater → "plan a tank" | Done |
| Access: narrow doors | Narrowest measured passage under 75 cm → flag | Done |
| Photo vs. conversation | Agreement raises confidence, disagreement is a conflict, a correction wins | Done |

## 4. The team's ideas, merged

| Idea (from the idea notes) | Decision | Status |
|---|---|---|
| Counterevidence: the exact quote next to the photo | Conflicts list one option per source with its quote or photo | Done |
| Corrections you can see: highlight every field a new photo changed; keep confirmed answers until the planner accepts a change | "Updated" markers and banner; a correction stays and the differing evidence is offered as "Use the evidence" | Done |
| Visit simulator: write the checklist first, let a model write the conversation | 24 scripted visits offline, 24 model-written with a key; reported separately from hand-written cases | Done (team) |
| Promise list: what the consultant promised (7 m pipe, €3,500 cabinet, backup power) | "Consultant promises" on the handover | Done (team) |
| Sanity checks for tech: do the numbers fit? | PV size vs. consumption hint; spoken vs. photographed meter reading; model meter number vs. parser | Done |
| Sanity checks for people: who said it, whose data is it? | Contract holder check on the date of birth; consultant detected among anonymous speakers; a played video or phone call is ignored | Done |
| Reminders sorted by cost; cost numbers only from Reonic or from quotes in the transcript | "Before you leave" sorts by quoted cost, then impact. No invented costs | Done (team) |
| Photo guide: show an example of a good photo | Capture examples per slot | Done (team) |
| Confidence check: are 90 % answers right 90 % of the time? | Calibration chart per suite | Done (team) |
| Planner handover in English and German | Handover page, print to PDF; now also the key answers with their status | Done |
| Live recording that asks forgotten questions at a pause | Live copilot, hands-free follow-ups | Done (team), needs a paid smoke test |
| Roof detection: tile type from the close-up; pitch only from a plan or measurement | Reading step suggests the tile type with the photo as evidence; pitch comes from the conversation with its basis (drone, invoice, estimate) | Done, verify with key |
| Photo feedback as the first demo moment: glare on the meter, retake, checklist updates | Sample retake in the demo visit; quality reasons name what must be visible | Done (team) |
| Hand-off tasks: voice reliability, phone test, evaluation and demo | See `TEAM_HANDOFF.md` | Open: needs real devices and a key |
| Suggestion from the OnlyPanels team: find the data the customer does not give | Address check against the Bavarian monument register. Census build year, tree shade and the 3D roof model are the next sources (see below) | First source done |

## 5. Decisions worth knowing

1. **Date of birth is prefilled, never final.** The brief's checklist has the field and the conversations state it. The value is taken from the conversation and always has status "needs human". When the contract is in another person's name, the note says so.
2. **A reading from one photo is capped.** Confidence at most 85 %; below 65 % the answer is prefilled and waits for a person. Two kinds of source that agree get a bonus.
3. **Conflicts are not resolved silently**, with two exceptions that are shown as "superseded": a measurement or document against an estimate, and an explicit later correction.
4. **"Not sure" keeps a person in the loop.** It does not overrule a definite photo and does not create a conflict.
5. **No invented numbers.** Costs appear only when the consultant quoted them. The business case in `docs/DEMO.md` uses variables the team fills with Reonic's answers.

### Photo human-in-the-loop

1. Every photo gets a verdict `{ subject, subjectMatchesSlot, quality, confidence, action }` (`photoVerdict` in `public/photo-review.mjs`), the same rules online (model) and offline (hand labels plus image measures for dark, blur, tilt).
2. accept: the photo fills its slot. A free photo ("Take photo", "Choose from gallery") goes to the best matching open slot and the card says which; the person can move it.
3. retake (right subject, poor photo) and wrong (another subject): the photo is kept with status `rejected` and its reason, fills no slot and feeds no fact or cross-check; the slot shows "Needs a new photo".
4. The person chooses: Take again (replaces it), Use anyway (fills the slot as manual evidence, "confirmed by you despite: <issue>"), move it to another slot ("It is actually …"), or Delete.
5. confirm (unsure): never assigned silently; nothing is filled until the person names the slot.
6. Rejected photos stay visible under "Rejected" in the Photos tab, and the handover and the JSON export (`rejected_photos`) list them with their reasons.

## 6. Next sources (not built)

From the OnlyPanels suggestion, in order of value for this checklist:

1. Bavaria LoD2 3D buildings: roof pitch and roof area per side, to check the spoken pitch.
2. Census 2022, 100 m grid: typical year of construction nearby, as a prior for old cabinets and asbestos.
3. Bavaria single-tree map: shading as a roof obstacle.
4. Building footprints: distance from the planned outdoor unit to the neighbouring building.
