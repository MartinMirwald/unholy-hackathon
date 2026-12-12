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

| Time | Screen | Say |
|---|---|---|
| 0:00 | Home: "Who are you?" | "After every home visit a Reonic consultant fills a 55-field checklist by hand. It is slow, and an old meter cabinet or an asbestos roof slips through. Our copilot fills it from the conversation and the photos, and it never invents an answer." |
| 0:12 | I'm the consultant → name → the three steps → Let's start | "The consultant gets three steps: talk, photos, review. Nothing else on the screen." |
| 0:22 | Talk: Record now, a few seconds, stop (or Upload a recording) | "He just talks with the customer. One tap records, or he uploads the recording afterwards." |
| 0:35 | Photos: take two, one with glare | "The app shows the six photos the planner needs, with an example for each, and asks for a retake when the label is not readable." |
| 0:50 | Review → Finish visit | "At the end he sees only what needs him: the answers the copilot is not sure about, and what to do before he leaves." |
| 1:00 | See a demo → Visit 1 → Checklist: Tile type, then the timeline | "A real 30-minute Reonic conversation with nine unsorted photos. Every answer shows its evidence. The homeowner guessed beaver tails, the consultant corrected him, the photo agrees. We take the correction and keep the old quote visible." |
| 1:25 | Overview → flags, Address check with a public building | "Flags: old meter cabinet with the €3,500 he quoted, a possible asbestos roof. And data the homeowner does not have: the Bavarian monument register and the building map." |
| 1:40 | Home → I'm the homeowner → Talk instead | "Second way in: the homeowner prepares the visit alone. A voice assistant asks what a homeowner can answer, explains a question when asked, accepts I don't know, and guides five safe photos. Pause, come back later, it continues." |
| 2:05 | Customers → open the record → Overview, Checklist, Photos, Handover | "Everything lands in one record per customer: conversation, photos, checklist, handover. Answers from the homeowner are marked as said by the customer." |
| 2:20 | Evaluation page | "How we know it works: answer keys for all three Reonic conversations with their traps. N of 79 with the model, zero invented. This is what still fails." |
| 2:35 | Export JSON, other checklist, close | "Reonic's output format, and any checklist built from the same blocks. Thank you." |

## 2. Live demo, 5 minutes

The four steps from Reonic's brief, for a live round or a longer recording.

| Time | Screen | Say |
|---|---|---|
| 0:00 | Title | "After every home visit a consultant fills this checklist by hand. It is slow, and an old meter cabinet or an asbestos roof slips through. Our copilot fills it from the photos and the conversation." |
| 0:20 | New visit → Visit 1 | "A visit happens. A real 30-minute conversation with anonymous speakers, and nine unsorted photos." Let the pipeline panel run. "Four separate steps: sort and read the photos, extract facts, cross-check, fill." |
| 1:00 | Checklist, open "Tile type" | "The checklist filled itself. Every answer has its evidence. The homeowner guessed beaver tails, the consultant corrected him, the photo agrees. The guess is still there, marked superseded." |
| 1:30 | "When should the project be carried out?" | "At minute one he says as soon as possible. At minute 27 he says four to six months, not before. We take the correction." |
| 1:50 | "Meter number", "Customer's date of birth" | "The number was spelled out digit by digit; a parser checks the model. The date of birth is the wife's, because the contract is in her name. It is prefilled and waits for a person." |
| 2:15 | Photos → upload slots | "Photos are in their slots. Several slots say: taken on site, not uploaded. The consultant mentioned those photos in the conversation, so nobody needs to drive back." |
| 2:40 | Visit overview → Before you leave | "Flags: old meter cabinet with the €3,500 he quoted. The reading he read aloud does not match the photographed meter. A finger in a photo." |
| 3:10 | Import photos: corrugated roof, half-timbered house | "Two more photos. Possible asbestos roof. Possible heritage protection." |
| 3:30 | Open transcript → Add email → "In 2-3 months would suit us after all." | "A second source disagrees. The field turns into a conflict, shows both sources, one tap settles it, and the checklist marks what changed." |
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
