// Invented site-visit cases for the offline evaluation. Every case is synthetic: the transcript lines
// are made up, and the photos are the team's labelled AI-generated challenge images (photo-labels.mjs),
// never real site photos. Expected answers are ground truth for the invented situation, not tuned to
// the rules, so a miss shows a gap in the rules. Cases use the same shape as `reonicCases`.
import { labelledPhoto, parseTranscript, scoreCases } from './visit.mjs'

const REPLACE = 'Meter cabinet replacement'
const CHANGE = 'Meter change needed?'

export const syntheticCases = [
  { id: 'synthetic-meter-mismatch-en', name: 'Spoken 1.8.0 differs from photo (synthetic)', synthetic: true, language: 'en', photos: [2],
    lines: ['Consultant: Meter reads 1.8.0 37,906 kWh.'],
    expected: {}, actions: ['meter-mismatch'], noActions: ['photo-meter'], why: 'invented; photo label 2 shows 1.8.0 = 48312.7' },
  { id: 'synthetic-meter-mismatch-de-spoken', name: 'Spoken German meter reading differs from photo (synthetic)', synthetic: true, language: 'de', photos: [11],
    lines: ['Berater: Zählerstand eins komma acht komma null, siebenunddreißigtausendneunhundertsechs.'],
    expected: {}, actions: ['meter-mismatch'], noActions: [], why: 'invented; photo label 11 shows 1.8.0 = 48312.7' },
  { id: 'synthetic-meter-match-de-written', name: 'Written German reading with decimal comma matches photo (synthetic)', synthetic: true, language: 'de', photos: [11],
    lines: ['Berater: Zählerstand 1.8.0 steht bei 48.312,7 kWh.'],
    expected: {}, actions: [], noActions: ['meter-mismatch'], why: 'invented; photo label 11, 48.312,7 = 48312.7' },
  { id: 'synthetic-meter-match-de-spoken', name: 'Spoken German meter reading matches photo (synthetic)', synthetic: true, language: 'de', photos: [2],
    lines: ['Berater: Zählerstand eins komma acht komma null, achtundvierzigtausenddreihundertzwölf.'],
    expected: {}, actions: [], noActions: ['meter-mismatch'], why: 'invented; photo label 2, 48312 is within 1 kWh of 48312.7' },
  { id: 'synthetic-meter-export-only-en', name: 'Export register 2.8.0 is not compared with 1.8.0 (synthetic)', synthetic: true, language: 'en', photos: [2],
    lines: ['Consultant: The export register 2.8.0 shows 1,204 kWh.'],
    expected: {}, actions: [], noActions: ['meter-mismatch'], why: 'invented; a 2.8.0 value is not a 1.8.0 reading' },
  { id: 'synthetic-ferraris-old-cabinet-de', name: 'Old cabinet with Ferraris meter, German (synthetic)', synthetic: true, language: 'de', photos: [30],
    lines: ['Kundin: Der Zähler hat noch eine Drehscheibe.'],
    expected: { [REPLACE]: { value: 'Yes', why: 'invented; photo label 30: wooden board, screw fuses' }, [CHANGE]: { value: 'Yes', why: 'photo label 30: Ferraris meter' } },
    actions: ['cabinet'], noActions: [], why: 'invented; photo label 30' },
  { id: 'synthetic-ferraris-wooden-board-en', name: 'Wooden board with Ferraris meter (synthetic)', synthetic: true, language: 'en', photos: [19],
    lines: ['Homeowner: The meter still has a spinning disc.'],
    expected: { [REPLACE]: { value: 'Yes', why: 'invented; photo label 19: wooden board' }, [CHANGE]: { value: 'Yes', why: 'photo label 19: Ferraris meter' } },
    actions: ['cabinet'], noActions: [], why: 'invented; photo label 19' },
  { id: 'synthetic-mixed-cabinet-de', name: 'Mixed screw-fuse and breaker cabinet, German (synthetic)', synthetic: true, language: 'de', photos: [44],
    lines: ['Berater: Hier sitzen Schraubsicherungen neben Leitungsschutzschaltern.'],
    expected: { [REPLACE]: { value: 'Yes', why: 'invented; photo label 44; screw fuses present (unconfirmed by an electrician)' } },
    actions: ['cabinet'], noActions: [], why: 'invented; photo label 44' },
  { id: 'synthetic-cabinet-space-en', name: 'Modern cabinet with free meter position (synthetic)', synthetic: true, language: 'en', photos: [16],
    lines: ['Consultant: There is a free meter position and room for the smart meter gateway in the cabinet.'],
    expected: { [REPLACE]: { value: 'No', why: 'invented; photo label 16: circuit breakers, free meter position stated' } },
    actions: [], noActions: ['cabinet'], why: 'invented; photo label 16' },
  // Known gap: no rule reads cabinet space or a spoken Ferraris meter from the transcript.
  { id: 'synthetic-cabinet-full-de', name: 'Full meter cabinet, Ferraris only spoken, German (synthetic)', synthetic: true, language: 'de', photos: [18],
    lines: ['Berater: Im Zählerschrank ist kein Platz mehr für einen zweiten Zähler.', 'Berater: Für den Wärmepumpentarif brauchen wir einen separaten Zähler.', 'Kundin: Wir haben noch den alten Zähler mit der Drehscheibe.'],
    expected: { [REPLACE]: { value: 'Yes', why: 'invented; no free position for the second meter the heat-pump tariff needs (unconfirmed by an electrician)' }, [CHANGE]: { value: 'Yes', why: 'invented; spoken Drehscheibe = Ferraris' } },
    actions: [], noActions: [], why: 'invented; photo label 18: digital meter and breakers, the spoken German facts are not read by the local rules' },
  { id: 'synthetic-hak-rated-de', name: 'HAK with readable rating, German (synthetic)', synthetic: true, language: 'de', photos: [20],
    lines: ['Berater: Am Hausanschlusskasten steht 3 x 35 A, den mache ich nicht auf.'],
    expected: {}, actions: [], noActions: ['fuse-rating', 'photo-fuse'], why: 'invented; photo label 20 shows 3 × 35 A' },
  { id: 'synthetic-hak-no-label-en', name: 'HAK without readable rating, homeowner guesses (synthetic)', synthetic: true, language: 'en', photos: [42],
    lines: ['Consultant: The HAK was already open when I got here. I did not touch it and the fuse rating is not readable. I will report it to the grid operator.', 'Homeowner: I think it is 63 A.'],
    expected: {}, actions: ['fuse-rating'], noActions: ['photo-fuse'], why: 'invented; photo label 42 has no rating; a remembered rating is unconfirmed' },
  { id: 'synthetic-hak-dark-de', name: 'Dark HAK photo, German (synthetic)', synthetic: true, language: 'de', photos: [45],
    lines: ['Berater: Der HAK hängt im dunklen Keller.'],
    expected: {}, actions: ['photo-fuse'], noActions: ['fuse-rating'], why: 'invented; photo label 45 has a quality problem and does not fill the slot' },
]

/** The synthetic cases as visits with parsed transcript segments and labelled photos. */
export function syntheticVisits() {
  return syntheticCases.map(c => ({ ...c, segments: parseTranscript(c.lines.join('\n')), photos: c.photos.map(labelledPhoto) }))
}

/** Appends the scored synthetic suite to an offline report as its last suite and returns the report. */
export function withSyntheticSuite(report, fields) {
  report.suites.push({ label: 'Synthetic cases (invented transcripts, labelled challenge photos)', synthetic: true, ...scoreCases(fields, syntheticVisits()) })
  return report
}
