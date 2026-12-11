# Photo evidence evaluation

I ran the photo review endpoint on all 48 Gemini-generated JPEGs from the supplied challenge archive. The photo index below is the archive order used by the app. These are fictional fixtures. The exercise checks attachment and follow-up decisions, with no independent ground truth for measurements, equipment ratings, or material.

## Results

The first conservative pass attached 28 photos, asked for confirmation on 10, and asked for a retake on 10. All 19 manually checked examples matched their expected attachment or hold decision. The rest were exploratory. This is not an accuracy score for the whole archive.

Visual review found that the two checks agreed on an under-sink water heater as the existing heating system. I tightened the rule to require visible evidence of central space heating and reran eight heating-related images. Five were attached. The under-sink appliance was held for confirmation, and two needed a retake. Combining the full pass with these eight retests gives 26 attachments, 11 confirmations, and 11 retakes. The additional manually checked under-sink case was held as expected.

| Photo | What the revised review did |
| --- | --- |
| 0 · Tile close-up | Attached it as a close-up. A separate question asks the planner to verify the tile type. |
| 2 and 11 · Meter close-ups | Held both. The register and reading are visible, but the serial number is outside the useful crop. |
| 3 · Blurry roof view | Asked for a sharper photo instead of attaching it. |
| 19 and 34 · Cabinet views | Attached the cabinet photos based on visible layout. The photo model entered no replacement decision. |
| 20 and 42 · Electrical enclosures | Asked for confirmation of the enclosure’s purpose from a readable identification label or documentation. |
| 25 · Corrugated roof | Attached the roof view. The roofing material still needs independent confirmation. |
| 31 · Under-sink water heater | Held it after the space-heating rule was tightened. |
| 35 · Meter with glare | Requested a retake and named the details that need to be visible. |

The archive had no automatic assignment to the 1.8.0 meter photo slot. A complete positive meter capture on a real site remains a useful test.

## Reproduce

Start the app with vision enabled, then run:

```sh
npm run evaluate:photos
npm run evaluate:photos -- --ids 2,11,19,20,31,35
```

The evaluator uses the original JPEGs and writes the outcome and any follow-up reason per photo. The browser also runs a basic image-quality check before uploading a new capture. Both model checks can still agree on the wrong subject. An attachment documents the photo’s apparent subject. Technical values need human verification or separate evidence.
