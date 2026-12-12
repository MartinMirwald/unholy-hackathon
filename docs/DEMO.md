# Demo script, pitch outline, business case

Submission: Saturday 23:59. Reonic's deck asks for a demo video; the brief also lists code with README and a short pitch deck. Finalist pitches are on Sunday.

## 1. Demo video, 5 minutes

Record with an API key after the checks in `VERIFY_WITH_KEY.md`. Keep a second take without a key (local rules) as the fallback: the same clicks work.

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

## 2. Pitch deck, 6 slides

1. **Problem.** The checklist that planning starts from is filled by hand after the visit. Things slip through: meter cabinet, asbestos, a photo nobody took. Reonic's own number: 30 % of an installer's day goes to the actual job.
2. **What we built.** One screenshot of the filled checklist with evidence. Photos and conversation in, checklist out, flags for consultant and planner.
3. **Pipeline.** The diagram from the README. One line per step. "The model reads, deterministic code decides and verifies."
4. **How we tested.** The table from the README with the model numbers filled in. The traps we wrote into the answer keys. The misses.
5. **Value for installers.** The business case below with Reonic's numbers.
6. **What is next.** German conversations, more open data (roof pitch from the 3D building model, year of construction), the Reonic field app.

## 3. Business case: method, not invented numbers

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

## 4. Questions still open for Reonic

1. Minutes to fill the checklist today, and who fills it: the consultant on site or later in the office?
2. Share of projects with a second visit, and how long one takes with driving.
3. How often an installation-day surprise happens and its typical cost.
4. Which fields must a person always confirm?
5. Do you know which photos belong to which transcript, or is our pairing fine?
