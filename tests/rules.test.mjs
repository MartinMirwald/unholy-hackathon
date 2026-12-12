// Edge cases for the offline fact extractor and the cross-check. Most come straight from the traps
// in the three Reonic conversations: guesses that are measured later, forgotten meters, changed plans.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { exportChecklist, flattenChecklist, labelledPhoto, review } from '../public/visit.mjs'
import { consultantSpeakers, offlineTranscript, photoMentions, spokenSerial } from '../public/transcript-rules.mjs'
import { photoFindings } from '../public/photo-review.mjs'

const data = new AdmZip(fileURLToPath(new URL('../2026_12_11_munich_csse_Hackathon/data_reonic_.zip', import.meta.url)))
const archive = name => JSON.parse(data.readAsText('data_reonic_big_hack/' + name))
const fields = flattenChecklist(archive('checklist.example.en.json'))
const electrical = JSON.parse(readFileSync(new URL('../examples/checklist.electrical.en.json', import.meta.url)))
const item = (result, title) => result.items.find(entry => entry.title === title && entry.values.length) || result.items.find(entry => entry.title === title)
const ids = result => result.actions.map(action => action.id)
const talk = (...lines) => lines.map(([speaker, text], index) => ({ timeSeconds: index * 10, speaker, text }))
const C = 'Consultant', H = 'Homeowner'

test('a meter number spelled out digit by digit becomes the printed number', () => {
  assert.equal(spokenSerial('One E S Y, one one six one, two zero four nine three seven.'), '1ESY1161204937')
  assert.equal(spokenSerial('The meter number is one, I, T, R, zero zero five seven, two one four eight, six nine. And the reading is forty-eight thousand.'), '1ITR0057214869')
  assert.equal(spokenSerial('Ceilings, two forty-five or so?'), null)
  assert.equal(spokenSerial('And the attic one.'), null)
})

test('anonymous speakers: the one who measures and photographs is the consultant', () => {
  const segments = archive('transcript-2.json').segments
  assert.deepEqual([...consultantSpeakers(segments)], ['Speaker 1'])
  // Speaker 4 is a customer video the consultant plays. Its wishes are not this household's.
  const wishes = offlineTranscript(segments).cues.filter(cue => cue.key === 'customer')
  assert.ok(wishes.every(cue => segments[cue.index].speaker !== 'Speaker 4'))
  // One unlabelled speaker (no diarisation) is nobody in particular.
  assert.equal(consultantSpeakers(talk(['Unidentified speaker', 'Let me photograph the meter cabinet.'])).size, 0)
})

test('a later, more realistic timeline replaces "as soon as possible"', () => {
  const result = review(fields, { segments: talk([H, 'As soon as possible, honestly.'], [C, 'Okay.'], [H, 'Let’s be realistic. Two, three months from now.'], [C, 'Then two to three months.']) })
  const timeline = item(result, 'When should the project be carried out?')
  assert.deepEqual(timeline.values, ['In 2-3 months'])
  assert.equal(timeline.status, 'filled')
  assert.match(timeline.note, /superseded: corrected later/)
})

test('two different timelines with no correction stay a conflict the user settles with one tap', () => {
  const result = review(fields, { segments: talk([H, 'As soon as possible.'], [C, 'Fine.'], [H, 'In 4-6 months would also work.']) })
  const timeline = item(result, 'When should the project be carried out?')
  assert.equal(timeline.status, 'conflict')
  assert.deepEqual(timeline.options.map(option => option.values[0]).sort(), ['As soon as possible', 'In 4-6 months'])
  const settled = review(fields, { segments: talk([H, 'As soon as possible.'], [C, 'Fine.'], [H, 'In 4-6 months would also work.']), edits: { [timeline.id]: timeline.options[1].values } })
  assert.equal(item(settled, 'When should the project be carried out?').status, 'filled')
})

test('the measured distance to the neighbours replaces the homeowner\'s guess', () => {
  const result = review(fields, { segments: talk([C, 'How far is it to the neighbour’s?'], [H, 'Six metres at least, I’d say.'], [C, 'Let me measure.'], [C, 'Three sixty. To the neighbour’s kitchen window.']) })
  const distance = item(result, "How far is the heat pump's location from neighbouring buildings?")
  assert.deepEqual(distance.values, ['< 5 m'])
  assert.match(distance.note, /measurement on site replaces an estimate/)
  assert.ok(ids(result).includes('noise-distance'))
})

test('the roofer\'s invoice replaces the remembered roof pitch', () => {
  const result = review(fields, { segments: talk([C, 'Do you know the pitch?'], [H, 'The roofer said forty degrees, I think. Roughly.'], [C, 'Okay.'], [H, 'I have the roofer’s invoice here somewhere.'], [H, 'Here. Thirty-five degrees. Not forty.']) })
  assert.deepEqual(item(result, 'Roof pitch').values, ['35°'])
  assert.equal(item(result, 'Roof pitch').status, 'filled')
})

test('a single estimate is prefilled and asks for a person', () => {
  const result = review(fields, { segments: talk([C, 'What’s the roof pitch roughly? Over thirty?'], [H, 'More like forty. Forty on the main roof.']) })
  assert.deepEqual(item(result, 'Roof pitch').values, ['40°'])
  assert.equal(item(result, 'Roof pitch').status, 'needs human')
})

test('the forgotten balcony kit corrects "no, nothing"', () => {
  const result = review(fields, { segments: talk([C, 'Do you have any PV at all at the moment? A balcony module, anything?'], ['Partner', 'No, nothing.'], [H, 'Well, Jonas has that plug-in thing on his balcony.']) })
  assert.deepEqual(item(result, 'Existing PV system (incl. balcony solar)').values, ['Yes'])
  assert.ok(ids(result).includes('existing-systems'))
})

test('"not sure" on site plus an old cabinet in the photo: answer prefilled, a person decides', () => {
  const result = review(fields, { segments: talk([C, 'Whether it has to be replaced, I honestly can’t say. The electrician has to look.'], [H, 'Hmm.']), photos: [labelledPhoto(30)] })
  const cabinet = item(result, 'Meter cabinet replacement')
  assert.deepEqual(cabinet.values, ['Yes'])
  assert.equal(cabinet.status, 'needs human')
  assert.match(cabinet.note, /left as “Not sure”/)
})

test('photo and conversation that agree are more certain than either alone', () => {
  const said = talk([C, 'These are concrete, Frankfurt pan tiles.'], [H, 'Okay.'])
  const alone = item(review(fields, { segments: said }), 'Tile type').confidence
  const both = item(review(fields, { segments: said, photos: [labelledPhoto(41)] }), 'Tile type').confidence
  assert.ok(both > alone)
})

test('a photo the consultant mentions but did not upload is flagged as such', () => {
  const segments = talk([C, 'So, this is the old boiler. Let me get a picture of the whole thing.'], [H, 'Sure.'], [C, 'I’ll photograph the meter cabinet open.'], [H, 'Go ahead.'])
  assert.deepEqual(photoMentions(segments).map(mention => mention.title), ['Photos of the current heating system', 'Photos of the meter cabinet'])
  const result = review(fields, { segments, photos: [labelledPhoto(19)] })
  assert.equal(item(result, 'Photos of the meter cabinet').status, 'filled')
  const heating = item(result, 'Photos of the current heating system')
  assert.equal(heating.status, 'missing')
  assert.ok(heating.mentioned)
  assert.match(result.actions.find(action => action.id === 'missing-upload').description.en, /Photos of the current heating system/)
})

test('the checklist\'s own photo quality item is pre-ticked from the quality checks, a person confirms', () => {
  const clean = item(review(fields, { photos: [labelledPhoto(19), labelledPhoto(41)] }), 'Photo quality check')
  assert.equal(clean.status, 'needs human')
  assert.match(clean.note, /consultant confirms/)
  assert.equal(clean.values.length, 3)
  const spoiled = item(review(fields, { photos: [labelledPhoto(19), labelledPhoto(3)] }), 'Photo quality check')
  assert.equal(spoiled.status, 'needs human')
  assert.ok(!spoiled.values.includes('No fingers, shadows or other objects in the picture'))
  assert.ok(!spoiled.values.includes('No distracting reflections'))
})

test('a correction stays in place, and evidence that disagrees is offered as a suggestion', () => {
  const tileId = fields.find(field => field.title === 'Tile type').id
  const result = review(fields, { photos: [labelledPhoto(41)], edits: { [tileId]: ['Beaver tail'] } })
  const tile = item(result, 'Tile type')
  assert.deepEqual(tile.values, ['Beaver tail'])
  assert.deepEqual(tile.suggestion.values, ['Frankfurt pan tile'])
  const confirmed = item(review(fields, { photos: [labelledPhoto(41)], edits: { [tileId]: ['Frankfurt pan tile'] } }), 'Tile type')
  assert.equal(confirmed.suggestion, undefined)
  assert.deepEqual(confirmed.evidence.map(source => source.kind), ['manual', 'photo'])
})

test('an email from the homeowner is a source like the conversation', () => {
  const segments = [{ timeSeconds: null, speaker: 'Homeowner', text: 'We already have balcony solar on the garage.', reference: 'Email' }, { timeSeconds: null, speaker: 'Homeowner', text: 'In 2-3 months would suit us.', reference: 'Email' }]
  const result = review(fields, { segments })
  assert.deepEqual(item(result, 'When should the project be carried out?').values, ['In 2-3 months'])
  assert.match(item(result, 'When should the project be carried out?').evidence[0].label, /^Email · Homeowner/)
})

test('any checklist: conditional items are filled only while they are shown', () => {
  const list = flattenChecklist(electrical)
  const merging = review(list, { segments: archive('transcript-1.json').segments, photos: [labelledPhoto(19)] })
  assert.deepEqual(item(merging, 'Meters need merging?').values, ['Yes'])
  assert.match(item(merging, 'If meters are merged: both meter numbers').values[0], /1ESY1161204937 \+ 1EMH0015882306/)
  assert.ok(item(merging, 'Meter location'), 'shown because the cabinet is replaced')
  const single = review(list, { segments: archive('transcript-3.json').segments })
  assert.deepEqual(item(single, 'Meters need merging?').values, ['No'])
  assert.equal(item(single, 'If meters are merged: both meter numbers'), undefined)
  assert.equal(item(single, 'Meter location'), undefined, 'hidden: the cabinet question is not answered with Yes')
})

test('asbestos warning names the year of construction when it is known', () => {
  const result = review(fields, { segments: talk([H, 'The house was built in 1964.']), photos: [labelledPhoto(25)] })
  const flag = result.actions.find(action => action.id === 'roofRisk')
  assert.equal(flag.level, 'high')
  assert.match(flag.description.en, /Built 1964, before the 1993 asbestos ban/)
})

test('photo reading: codes become facts, unreadable details stay out', () => {
  const slots = [{ code: 'S1', ids: ['roof-a', 'roof-b'] }]
  const read = photoFindings({ slot: 'S1', caption: 'Corrugated garage roof', confidence: .7, fuses: 'not_visible', meter_board: 'not_visible', meter: 'digital', register: '1.8.0', reading: '48312,7', serial: '', fuse_rating: 'unreadable',
    roof_covering: 'corrugated_sheets', roof_features: ['dormer', 'solar_thermal_collectors'], building: 'half_timbered', heating: 'not_visible', hot_water: 'instantaneous_heater', wallbox: true, issues: ['finger', 'nonsense'] }, slots)
  assert.deepEqual(read.facts, { meterType: 'Digital', tile: 'Other', halfTimbered: 'Yes', hotWater: 'Instantaneous water heater', roofRisk: 'Possible fibre cement', solarThermal: 'Yes', obstacles: 'dormer', wallboxPresent: 'Yes', meterReading: '48312,7' })
  assert.deepEqual(read.suggested, ['roof-a', 'roof-b'])
  assert.equal(read.issues.length, 1)
  assert.equal(photoFindings(null), null)
})

test('an uploaded photo read by the model raises the asbestos flag and suggests its slot', () => {
  const roofSlot = fields.find(field => field.title === 'Photos of the roof surfaces').id
  const photo = { id: 'u1', name: 'Corrugated garage roof', url: 'data:image/jpeg;base64,AAAA', role: '', review: { status: 'confirm', slots: [], quality: [{ en: 'Confirm the slot.', de: '' }],
    findings: { caption: 'Corrugated garage roof', confidence: .7, facts: { roofRisk: 'Possible fibre cement', tile: 'Other' }, suggested: [roofSlot] } } }
  const result = review(fields, { photos: [photo] })
  assert.ok(ids(result).includes('roofRisk'))
  assert.equal(item(result, 'Photos of the roof surfaces').status, 'needs human')
  assert.deepEqual(item(result, 'Tile type').values, ['Other'])
  const confirmed = review(fields, { photos: [{ ...photo, confirmedSlots: [roofSlot] }] })
  assert.equal(item(confirmed, 'Photos of the roof surfaces').status, 'filled')
})

test('export follows the output format from the challenge brief', () => {
  const visit = { segments: archive('transcript-1.json').segments, photos: [19, 41, 3].map(labelledPhoto) }
  const output = exportChecklist(review(fields, visit), { name: 'Test', time: '2026-12-12T00:00:00.000Z' })
  const cabinet = Object.values(output.items).find(entry => entry.title === 'Meter cabinet replacement')
  assert.equal(cabinet.value, 'Yes')
  assert.equal(cabinet.status, 'filled')
  assert.ok(cabinet.confidence > .8)
  assert.ok(cabinet.evidence.some(source => source.type === 'photo') && cabinet.evidence.some(source => source.type === 'transcript' && Number.isInteger(source.segment)))
  const signature = Object.values(output.items).find(entry => entry.type === 'Signature')
  assert.equal(signature.value, null)
  assert.equal(signature.status, 'needs human')
  const statuses = new Set(Object.values(output.items).map(entry => entry.status))
  assert.ok([...statuses].every(status => ['filled', 'missing', 'conflict', 'needs human'].includes(status)))
  assert.ok(output.flags.some(flag => flag.level === 'high' && /meter cabinet/i.test(flag.text) && flag.quoted_cost_eur === 3500))
})

test('open data: the monument register prefills the heritage question as a hint a person confirms', async () => {
  const { lookupAddress, parseMonumentInfo } = await import('../opendata.mjs')
  // Shape of the real answer of the Bavarian monument service for Maximilianstraße 46, Augsburg (descriptions shortened).
  const answer = "GetFeatureInfo results:\n\nLayer 'bauensembleO'\nFeature 148000:\naktennummer = 'E-7-61-000-1'\nbeschreibung = 'Das Ensemble bezeichnet den historischen Stadtraum.\nZweite Zeile der Beschreibung.'\nbezeichnung = 'Altstadt Augsburg'\nverfahrensstand = 'Benehmen hergestellt.'\n\nLayer 'einzeldenkmalO'\nFeature 110331:\naktennummer = 'D-7-61-000-649'\ntradobjbez = 'Schaezler-Palais'\nfunktion = 'Adelspalast'\nadresse = 'Maximilianstraße 46'\nbeschreibung = 'Schaezler-Palais, jetzt Deutsche Barockgalerie.'\n"
  assert.deepEqual(parseMonumentInfo(answer), [
    { kind: 'ensemble', id: 'E-7-61-000-1', name: 'Altstadt Augsburg', address: null },
    { kind: 'listed', id: 'D-7-61-000-649', name: 'Schaezler-Palais', address: 'Maximilianstraße 46' },
  ])
  assert.deepEqual(parseMonumentInfo('GetFeatureInfo results:\n'), [])
  const place = state => ({ features: [{ properties: { street: 'Maximilianstraße', housenumber: '46', postcode: '86150', city: 'Augsburg', state }, geometry: { coordinates: [10.899, 48.365] } }] })
  const found = await lookupAddress('Maximilianstraße 46, Augsburg', { get: async (url, type) => type === 'json' ? place('Bayern') : answer })
  assert.equal(found.status, 'listed')
  assert.equal(found.label, 'Maximilianstraße 46, 86150 Augsburg')
  assert.equal((await lookupAddress('Unter den Linden 46, Berlin', { get: async () => place('Berlin') })).status, 'outside')
  // The geocoder answered with another house number: that is not this house.
  assert.equal((await lookupAddress('Maximilianstraße 12, Augsburg', { get: async (url, type) => type === 'json' ? place('Bayern') : answer })).status, 'unknown')

  const result = review(fields, { openData: found })
  const listed = item(result, 'Is the building listed (heritage protection)?')
  assert.deepEqual(listed.values, ['Yes'])
  assert.equal(listed.status, 'needs human')
  assert.match(listed.evidence[0].label, /Bavarian monument register · Schaezler-Palais, D-7-61-000-649/)
  assert.ok(ids(result).includes('heritage-register'))
  // The homeowner says "not listed", the register says listed: a conflict for a person to settle.
  const disputed = review(fields, { openData: found, segments: talk([C, 'Is the house listed?'], [H, 'No, no. Not listed.']) })
  assert.equal(item(disputed, 'Is the building listed (heritage protection)?').status, 'conflict')
})

test('the example from the brief: "a small heater under the sink" against a photo of a tank is a conflict', () => {
  const result = review(fields, { segments: talk([C, 'How do you heat your hot water?'], [H, 'We just have a small heater under the sink.']), photos: [labelledPhoto(39)] })
  const hotWater = item(result, 'How is hot water supplied?')
  assert.equal(hotWater.status, 'conflict')
  assert.match(hotWater.note, /Sources disagree/)
  assert.ok(hotWater.evidence.some(source => source.kind === 'photo') && hotWater.evidence.some(source => /heater under the sink/.test(source.quote || '')))
})

test('a sharp but incomplete photo still counts as evidence: the meter display without its serial number', () => {
  const photo = { id: 'm1', name: 'Meter display', url: 'data:image/jpeg;base64,AAAA', role: 'meter', review: { status: 'retake', role: 'meter', slots: [], quality: [{ en: 'Show the serial number too.', de: '' }],
    findings: { caption: 'Meter display', confidence: .8, facts: { meterType: 'Digital', meterReading: '48312.7' }, suggested: [] } } }
  const result = review(fields, { photos: [photo], segments: talk([C, 'Display says one point eight point zero, thirty-seven thousand nine hundred six.']) })
  assert.ok(ids(result).includes('meter-mismatch'))
  assert.equal(item(result, 'Photo of meter 1.8.0 (readable meter number and reading)').status, 'missing')
})

test('breakers but a rotating-disc meter in the photo: the cabinet answer is "Not sure", never a silent "No"', () => {
  const result = review(fields, { segments: talk([C, 'Let me photograph the cabinet.'], [H, 'Sure.']), photos: [labelledPhoto(22)] })
  const cabinet = item(result, 'Meter cabinet replacement')
  assert.deepEqual(cabinet.values, ['Not sure'])
  assert.notEqual(cabinet.status, 'filled')
  assert.deepEqual(item(result, 'Meter change needed?').values, ['Yes'])
})

// Findings from the independent review on 12 December.
const aiPhoto = (name, facts, confidence, status = 'accepted', extra = {}) => ({ id: name, name, url: 'data:,' + name, review: { status, slots: [], findings: { facts, confidence, suggested: [], ...extra } } })

test('a model reading of a photo does not outrank a measured statement, and an unaccepted photo never fills', () => {
  const said = talk([C, 'These are concrete, Frankfurt pan tiles.'], [H, 'Okay.'])
  const result = review(fields, { segments: said, photos: [aiPhoto('roof.jpg', { tile: 'Beaver tail' }, .3)] })
  const tile = item(result, 'Tile type')
  assert.equal(tile.status, 'conflict')
  assert.deepEqual(tile.values, ['Frankfurt pan tile'])
  assert.equal(exportChecklist(result).items[tile.id].value, null)
  assert.equal(exportChecklist(result).items[tile.id].candidates.length, 2)
  const alone = item(review(fields, { photos: [aiPhoto('roof.jpg', { tile: 'Beaver tail' }, .9, 'confirm')] }), 'Tile type')
  assert.equal(alone.status, 'needs human')
})

test('a weak hint is not ticked next to a firm checkbox answer', () => {
  const result = review(fields, { segments: talk([H, 'We have a hot water storage tank in the basement.'], [C, 'Okay.']), photos: [aiPhoto('sink.jpg', { hotWater: 'Instantaneous water heater' }, .3)] })
  const water = item(result, 'How is hot water supplied?')
  assert.deepEqual(water.values, ['Hot water storage tank'])
  assert.equal(water.status, 'needs human')
  assert.match(water.note, /Also possible/)
})

test('a slot the model only suggested is not exported as filled next to a confirmed photo', () => {
  const slot = fields.find(field => field.title === 'Photos of the meter cabinet')
  const confirmed = { id: 'a', name: 'a.jpg', url: 'data:,a', review: { status: 'accepted', slots: [slot.id] } }
  const suggested = aiPhoto('b.jpg', {}, .5, 'confirm', { suggested: [slot.id] })
  const result = review(fields, { photos: [confirmed, suggested] })
  assert.deepEqual(result.items.find(entry => entry.id === slot.id).values, ['a.jpg'])
})

test('a correction on a question asked in two blocks reaches both copies', () => {
  const copies = fields.filter(field => field.title === 'Meter number')
  assert.ok(copies.length > 1)
  const result = review(fields, { edits: { [copies[1].id]: ['1ISK0012345678'] } })
  for (const copy of copies) assert.deepEqual(result.items.find(entry => entry.id === copy.id).values, ['1ISK0012345678'])
})

test('a photo of corrugated sheets puts a spoken tile type back to a person', () => {
  const result = review(fields, { segments: talk([C, 'These are concrete, Frankfurt pan tiles.'], [H, 'Okay.']), photos: [labelledPhoto(25)] })
  const tile = item(result, 'Tile type')
  assert.deepEqual(tile.values, ['Frankfurt pan tile'])
  assert.equal(tile.status, 'needs human')
  assert.match(tile.note, /corrugated sheets/)
  assert.ok(ids(result).includes('roofRisk'))
})

test('the export names the option ids of a filled choice', () => {
  const result = review(fields, { segments: talk([C, 'These are concrete, Frankfurt pan tiles.'], [H, 'Okay.']) })
  const tile = item(result, 'Tile type')
  assert.equal(exportChecklist(result).items[tile.id].part_ids.length, 1)
})

test('sentences about the neighbour, hypotheticals and negations do not fill this house', () => {
  const keys = lines => Object.fromEntries(offlineTranscript(talk(...lines)).cues.map(cue => [cue.key, cue.values[0]]))
  const other = keys([[H, 'The neighbour\'s house is listed, by the way.'], [H, 'The neighbours have beaver tails. Ours are flat tiles.'], [H, 'The neighbour has a balcony solar module. We have nothing like that.']])
  assert.equal(other.listed, undefined)
  assert.equal(other.tile, 'Flat tile')
  assert.equal(other.existingPV, undefined)
  const hypo = keys([[H, 'If we had a hot water tank it would be easier, but we do not.'], [H, 'As soon as possible would be nice, but realistically not before next summer.']])
  assert.equal(hypo.hotWater, undefined)
  assert.notEqual(hypo.timeline, 'As soon as possible')
  assert.equal(keys([[H, 'We don\'t want a wallbox.']]).wallbox, 'No')
  assert.equal(keys([[H, 'There isn\'t a hot water tank.']]).hotWater, undefined)
  assert.equal(keys([[H, 'Not in 2-3 months, more like in 4-6 months.']]).timeline, 'In 4-6 months')
  assert.equal(keys([[H, 'The house is not a single-family house, it\'s a two-family house.']]).propertyType, undefined)
  assert.equal(keys([[H, 'The garage roof is corrugated Eternit from 1975.']]).roofRisk, 'Possible fibre cement')
})

test('a timeline corrected twice ends on the last correction', () => {
  const result = review(fields, { segments: talk([H, 'As soon as possible.'], [H, 'Actually no, in two to three months.'], [H, 'Sorry, let me correct that again: in six to twelve months, after the wedding.']) })
  assert.deepEqual(item(result, 'When should the project be carried out?').values, ['In 6-12 months'])
})

test('asbestos said out loud raises the flag without a photo', () => {
  const result = review(fields, { segments: talk([H, 'The garage roof is corrugated Eternit from 1975.'], [C, 'Okay.']) })
  assert.ok(ids(result).includes('roofRisk'))
})

test('open data stays a hint: no house number is unknown, no entry prefills nothing, an ensemble is weaker than a listing', async () => {
  const { lookupAddress } = await import('../opendata.mjs')
  const street = { features: [{ properties: { street: 'Maximilianstraße', postcode: '86150', city: 'Augsburg', state: 'Bayern' }, geometry: { coordinates: [10.899, 48.365] } }] }
  assert.equal((await lookupAddress('Maximilianstraße, Augsburg', { get: async () => street })).status, 'unknown')
  const none = review(fields, { segments: talk([C, 'Is the building listed?'], [H, 'No, it is not listed.']), openData: { status: 'none', label: 'Musterweg 1, 80331 München', hits: [] } })
  const listed = item(none, 'Is the building listed (heritage protection)?')
  assert.ok(!listed.evidence.some(source => source.kind === 'opendata'))
  assert.ok(!ids(none).includes('heritage-register'))
  const ensemble = review(fields, { openData: { status: 'ensemble', label: 'Maximilianstraße 40, 86150 Augsburg', hits: [{ kind: 'ensemble', id: 'E-7-61-000-1', name: 'Altstadt Augsburg' }] } })
  assert.equal(item(ensemble, 'Is the building listed (heritage protection)?').status, 'missing')
  const flag = ensemble.actions.find(action => action.id === 'heritage-register')
  assert.equal(flag.level, 'medium')
  assert.match(flag.description.en, /not listed/)
  const both = review(fields, { openData: { status: 'listed', label: 'x', hits: [{ kind: 'ensemble', id: 'E-1', name: 'Altstadt' }, { kind: 'listed', id: 'D-7-61-000-649', name: 'Schaezler-Palais' }] } })
  assert.match(both.actions.find(action => action.id === 'heritage-register').description.en, /Schaezler-Palais/)
})

test('open data: building outlines give the distance to the neighbour as a hint below what was measured on site', async () => {
  const { parseNeighbours, lookupSite } = await import('../opendata.mjs')
  const LAT = 48.137, LON = 11.575
  const mLat = m => m / 111320, mLon = m => m / (111320 * Math.cos(LAT * Math.PI / 180))
  const box = (id, building, x0, y0, x1, y1) => ({ type: 'way', id, tags: { building }, geometry: [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => ({ lat: LAT + mLat(y), lon: LON + mLon(x) })) })
  const home = box(1, 'detached', -6, -5, 6, 5)
  const near = parseNeighbours({ elements: [home, box(2, 'house', 9, -5, 21, 5), box(3, 'garage', 7, -2, 8.5, 2)] }, LAT, LON)
  assert.equal(near.bucket, '< 5 m')
  assert.ok(Math.abs(near.metres - 3) < .2)
  assert.equal(near.propertyType, 'Single-family house')
  assert.equal(parseNeighbours({ elements: [box(5, 'house', 20, 20, 30, 30)] }, LAT, LON).status, 'unknown')
  // One source failing leaves the other standing.
  const site = await lookupSite('Musterweg 1, München', {
    get: async (url, type) => type === 'json' ? { features: [{ properties: { street: 'Musterweg', housenumber: '1', postcode: '80331', city: 'München', state: 'Bayern', countrycode: 'DE' }, geometry: { coordinates: [LON, LAT] } }] } : 'GetFeatureInfo results:\n',
    post: async () => { throw new Error('HTTP 504') } })
  assert.equal(site.status, 'none')
  assert.equal(site.neighbours.status, 'unknown')

  const alone = review(fields, { openData: { status: 'none', hits: [], neighbours: near } })
  const distance = item(alone, "How far is the heat pump's location from neighbouring buildings?")
  assert.deepEqual(distance.values, ['< 5 m'])
  assert.equal(distance.status, 'needs human')
  assert.match(alone.actions.find(action => action.id === 'noise-distance').description.en, /map shows/)
  const measured = review(fields, { segments: talk([C, 'How far is it to the neighbour? Let me measure.'], [C, 'Seven forty. Seven metres forty to the neighbour\'s wall.']), openData: { status: 'none', hits: [], neighbours: near } })
  const onSite = item(measured, "How far is the heat pump's location from neighbouring buildings?")
  assert.deepEqual(onSite.values, ['5-10 m'])
  assert.equal(onSite.evidence[0].kind, 'transcript')
  assert.notEqual(onSite.status, 'conflict')
  assert.match(onSite.note, /building map suggests/)
})

// Second review round, 12 December.
test('guards keep true statements about this house and drop only the clause about someone else', () => {
  const keys = lines => Object.fromEntries(offlineTranscript(talk(...lines)).cues.map(cue => [cue.key, cue.values[0]]))
  assert.equal(keys([[H, 'My brother installed our balcony solar last year, so we have a balcony kit.']]).existingPV, 'Yes')
  assert.equal(keys([[H, 'My parents built the house. It is not listed.']]).listed, 'No')
  assert.equal(keys([[H, 'The neighbours have beaver tails, but ours are flat tiles.']]).tile, 'Flat tile')
  assert.equal(keys([[H, 'I am not sure whether it is listed.']]).listed, undefined)
  assert.equal(keys([[H, 'We don\'t want it as soon as possible.']]).timeline, undefined)
  assert.equal(keys([[C, 'As soon as possible or more like in 4-6 months?']]).timeline, undefined)
  assert.equal(keys([[H, 'The asbestos was removed in 2010.']]).roofRisk, undefined)
  const far = keys([[C, 'How far is it to the neighbours?'], [H, 'The hedge is two metres high.'], [C, 'Fourteen metres to their wall.']])
  assert.equal(far.distance, '10-20 m')
  const born = keys([[C, 'And your date of birth?'], [H, 'Our son was born on the third of May.'], [H, 'Mine is the eleventh of February, forty-six.']])
  assert.match(born.dob, /February/)
})

test('a rule that rests on a model reading proposes the cabinet answer, a person confirms', () => {
  const photo = { id: 'c', name: 'cabinet.jpg', url: 'data:,c', review: { status: 'accepted', slots: [], findings: { facts: { fuseType: 'Screw-in fuses', board: 'Wooden board' }, confidence: .9, suggested: [] } } }
  const cabinet = item(review(fields, { photos: [photo] }), 'Meter cabinet replacement')
  assert.deepEqual(cabinet.values, ['Yes'])
  assert.equal(cabinet.status, 'needs human')
})
