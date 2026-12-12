# Evaluation data the team should collect

The offline suites today use AI-generated challenge photos, one real Reonic transcript and invented ("synthetic") cases in `public/synthetic-cases.mjs`. The synthetic cases are a stopgap. Real photos and transcripts let us measure prompt and rule changes honestly.

## Photos wanted

One photo per bullet at least, in daylight and in poor light:

- Ferraris (rotating-disc) meter, number and disc readable.
- Electronic meter showing both 1.8.0 (import) and 2.8.0 (export) on the display.
- Smart meter (iMSys, intelligentes Messsystem) with its gateway.
- Full meter cabinet (Zählerschrank) with no free meter position, and one with a free position.
- Wooden board with screw-in fuses (Schraubsicherungen).
- Mixed cabinet: screw-in fuses next to circuit breakers.
- Closed HAK (Hausanschlusskasten, house connection box) with a readable rating label.
- Sealed HAK with the rating hidden or unreadable.
- Fuse ahead of the meter: screw fuse or SLS (selective main circuit breaker).
- RCD (FI) present or absent in the cabinet.
- Signs of TN-C (combined PEN conductor) versus TN-S (separate N and PE).
- Two-tariff meter showing 1.8.1 and 1.8.2.
- Electronic meter display cycling through its registers: one photo per register.

## Transcripts wanted

- German, English and mixed-language conversations.
- Meter readings read aloud (digits and number words, with and without the register name 1.8.0 / 2.8.0).
- Main fuse ratings stated aloud ("3 × 35 A", "63 Ampere"), including ones the homeowner only remembers.
- Talk about cabinet space ("kein Platz mehr", "free row").

## How to label

- Photos: use the fact ids in `public/photo-labels.mjs:4` (`fuseType`, `board`, `meterType`, `meterReading`, `fuseRating`, ...), plus `role`, `slots` and `quality`.
- Cases: use the shape at `public/visit.mjs:416-439`: `expected` (by checklist title, with `value`, `values` or `contains`), `actions`, `noActions` and a `why` that names the transcript segment numbers or photo index it comes from.
- Mark real material `real: true`. Never copy the `synthetic: true` flag onto it.

## Consent and redaction

Get the homeowner's consent before sharing. Remove or blur names, addresses, dates of birth and meter numbers in photos and transcripts before they enter the repository.

## Safety

Never open a HAK or break a seal to get a photo. Photograph only what is visible with the box closed.

- Open only the normal cabinet door, never a sealed or touch-protection cover.
- No live work.
- If a HAK is found open or with a broken seal, do not touch it and tell the grid operator (Netzbetreiber).

## Who confirms electrical labels

A qualified electrician confirms every electrical label (fuse ratings, meter type, whether a cabinet must be replaced) before it counts as ground truth.
