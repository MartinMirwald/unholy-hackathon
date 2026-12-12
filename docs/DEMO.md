# Demo script, pitch outline, business case

## 0. What is submitted, and how it is judged

Checked on the Hack&More platform on 12 December.

| Field on Hack&More | Required | Note |
|---|---|---|
| Title | yes | |
| Github Repo | yes | "Make sure that the judges can access your repo." The repo is public. Judges read the README first |
| Video Pitch | yes | "Do a 2-3 minutes pitch of your Solution build." Two to three minutes, not five |
| Langfuse Project Link | bonus track | |
| Video Langfuse | bonus track | "Explain how you evaluated your Agent and made use of Langfuse." |

- Submissions close on Saturday 23:59, hard deadline.
- Sunday 09:00 to 12:00 is the first judging round, winners are announced at 12:30, online. Plan as if nobody from the team can explain anything: the video and the README have to carry it.
- Reonic's brief describes a five-minute demo in four steps. The submitted video is shorter, so section 1 is a 2:45 cut of the same four steps, and section 2 is the full five-minute version for a live round.
- Langfuse judges two things: "fit to your problem" and "real improvement". Their slides suggest angles: cost and tokens per step, scoring quality, a model as judge, testing 50 real cases.

Say once in the video that the test visits pair Reonic's photos and conversations ourselves (they are not linked in the data), so a mismatch between a photographed meter and a reading said aloud shows the check working, not a fact about that household.

## 1. Video pitch for the submission, 2:45

Record on the deployed app with the API key set, after the checks in `VERIFY_WITH_KEY.md`. Record the phone-size part in a narrow browser window. Use a public building address, never a customer's.

Click paths match the final app (ux-final). Labels in quotes are the exact button texts in English.

1. **0:00 Sign in.** Home "Who are you?" → "I'm the consultant" → "Use demo account". Say: "After every home visit a Reonic consultant fills a 55-field checklist by hand. Our copilot fills it from the conversation and the photos, and it never invents an answer."
2. **0:10 Quick tour.** "See a demo" → "Quick tour: every status and flag". Open Checklist, tap "Tile type". Say: "Every answer shows its evidence. The homeowner guessed, the consultant corrected him, the photo agrees. The old quote stays visible." Then "Exit demo".
3. **0:30 Guided visit.** Home → "Start a site visit" → customer name → "Continue" → "Let's start". Say: "Three steps: Talk, Photos, Review."
4. **0:40 Talk with consent.** Tap record: the "Before you record" sheet, tick "Everyone present has agreed to the recording.", "Agreed, start recording". For the video use "Replay sample visit". Show "What the conversation left open": mark one item "Ask now" or "Not applicable", then "Continue to photos". Say: "Recording only with consent, audio deleted once it is text. What the conversation left open is listed by cost."
5. **1:05 One-button camera.** "Take photo" opens the guided camera: a frame per subject, the level turns green when straight, a live hint line (add light, hold steady, glare, focus). Shutter → "Use photo". The verdict shows; an accepted photo moves on to "Next: ...". "Choose from gallery" is the small link for existing photos. Say: "One button. Every photo is checked and sorted into its slot; a glare shot is refused with the reason."
6. **1:25 Review flags and Finish.** "Continue to review": "Flags for the planner" (meter cabinet, asbestos). "Finish visit". Say: "At the end only what needs him, and what changes the offer."
7. **1:40 Record tabs.** Customers → open the record. Overview (figures, Follow-ups, the line "In the check-in the homeowner answers N questions and N photos, you cover the rest (X of 55 checklist fields)"), Talk, Checklist, Photos (one "Take photo" on top, slot status with "Example", Move / Use anyway / Delete only on photos that need a decision), Handover. Say: "One record per customer: conversation, photos, checklist, handover."
8. **2:00 Homeowner check-in.** Account → "Sign out" → "I'm the homeowner" → "Use demo account" → "Start your self check-in" → "Start". Intro line: "You answer N questions and N photos (about ten minutes), your consultant covers the rest". Answer two questions, tap "I don't know" on one, take one photo, "Send to my installer". Say: "The homeowner prepares the visit alone and can say I don't know: nothing is invented."
9. **2:20 Consultant notice.** Sign back in as consultant → Customers: the row shows "Needs on-site check: N items"; open it, the overview lists what to check on site, highest cost first. Say: "What the homeowner could not answer becomes the consultant's on-site list."
10. **2:32 EN/DE switch.** Tap "DE" in the top bar: the record, the camera and the check-in switch to German. Tap "EN" back. Say: "English and German, the checklist values stay canonical. Thank you."

Total 2:45. If time runs short, drop step 2 (the Quick tour) first.

## 2. Live demo, 5 minutes

The four steps from Reonic's brief, for a live round or a longer recording.

| Time | Screen | Say |
|---|---|---|
| 0:00 | Title | "After every home visit a consultant fills this checklist by hand. It is slow, and an old meter cabinet or an asbestos roof slips through. Our copilot fills it from the photos and the conversation." |
| 0:20 | See a demo → Visit 1 | "A visit happens. A real 30-minute conversation with anonymous speakers, and nine unsorted photos." Let the pipeline panel run. "Four separate steps: sort and read the photos, extract facts, cross-check, fill." |
| 1:00 | Checklist, open "Tile type" | "The checklist filled itself. Every answer has its evidence. The homeowner guessed beaver tails, the consultant corrected him, the photo agrees. The guess is still there, marked superseded." |
| 1:30 | "When should the project be carried out?" | "At minute one he says as soon as possible. At minute 27 he says four to six months, not before. We take the correction." |
| 1:50 | "Meter number", "Customer's date of birth" | "The number was spelled out digit by digit; a parser checks the model. The date of birth is the wife's, because the contract is in her name. It is prefilled and waits for a person." |
| 2:15 | Photos → upload slots | "Photos are in their slots. Several slots say: taken on site, not uploaded. The consultant mentioned those photos in the conversation, so nobody needs to drive back." |
| 2:40 | Overview → Follow-ups | "Flags: old meter cabinet with the €3,500 he quoted. The reading he read aloud does not match the photographed meter. A finger in a photo." |
| 3:10 | Import photos: corrugated roof, half-timbered house | "Two more photos. Possible asbestos roof. Possible heritage protection." |
| 3:30 | Talk → Add an email → "In 2-3 months would suit us after all." | "A second source disagrees. The field turns into a conflict, shows both sources, one tap settles it, and the checklist marks what changed." |
| 4:00 | Evaluation | "How we know it works. Answer keys for all three Reonic conversations, including the traps. N of 79 with the model. Here is what still fails." Show the misses. |
| 4:30 | Other checklist → electrical pre-check; Export JSON | "Any checklist from the same blocks, conditional items included. And the output in Reonic's format." |
| 4:50 | Close | "Voice on site, emails, a homeowner follow-up and the public monument register are in the product too. Thank you." |

Optional 20 seconds if time allows: *Start recording* and the live copilot asking the timeline question at a pause. Reonic's deck says "be voice-based".

## 3. Pitch deck, 6 slides

1. **Problem.** The checklist that planning starts from is filled by hand after the visit. Things slip through: meter cabinet, asbestos, a photo nobody took. Reonic's own number: 30 % of an installer's day goes to the actual job.
2. **What we built.** One screenshot of the filled checklist with evidence. Photos and conversation in, checklist out, flags for consultant and planner.
3. **Pipeline.** The diagram from the README. One line per step. "The model reads, deterministic code decides and verifies."
4. **How we tested.** The table from the README with the model numbers filled in. The traps we wrote into the answer keys. The misses.
5. **Value for installers.** The business case below with Reonic's numbers.
6. **What is next.** German conversations, more open data (roof pitch from the 3D building model, year of construction), the Reonic field app.

## 4. Business case: method, not invented numbers

Fill the variables with what Reonic tells you. Label anything else as an assumption on the slide.

Per visit:

```
saving per visit = minutes saved filling the checklist × consultant cost per minute
                 + share of visits with a second visit avoided × (visit time + driving) × cost per hour
                 + share of projects with a surprise avoided × average cost of that surprise
```

| Variable | Source |
|---|---|
| Minutes to fill the checklist by hand today | Ask Reonic (open question) |
| Minutes to review the prefilled checklist | Measure it: time one teammate reviewing test visit 1 |
| Share of projects that need a second visit, and its duration with driving | Ask Reonic |
| How often an installation-day surprise happens and what it costs | Ask Reonic. One data point is in the data: the consultant in transcript 1 quotes €3,500 for a new meter cabinet |
| Consultant cost per hour | Public pay data, labelled as such |
| Visits per installer per month | Ask Reonic |

Worked example, every number an assumption (not measured, not from Reonic): 20 minutes saved on the checklist × 40 EUR per hour = about 13 EUR. A second visit avoided in 10 % of visits × (2 hours with driving × 40 EUR) = about 8 EUR. Together about 21 EUR per visit. Our own estimate of the model cost is 2 to 4 EUR per full visit with live voice (unverified against a real bill). Replace the three assumptions with Reonic's numbers before quoting this anywhere.

Scale: Reonic's deck names 4,000+ installer companies and 10,000+ users. Multiply the per-visit saving by visits per installer and show the range, not a point value.

What the product can already show without any assumption:

- Fields filled automatically per visit (test visit 1: 29 of 55 offline).
- Photos the consultant mentioned but did not upload (test visit 1: 4). Each one is a possible second visit.
- Flags a tired person would miss: the meter mismatch, the contract holder, the superseded timeline.

## 5. Questions still open for Reonic

1. Minutes to fill the checklist today, and who fills it: the consultant on site or later in the office?
2. Share of projects with a second visit, and how long one takes with driving.
3. How often an installation-day surprise happens and its typical cost.
4. Which fields must a person always confirm?
5. Do you know which photos belong to which transcript, or is our pairing fine?
