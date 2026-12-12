// Hand-written labels for the 48 Reonic challenge photos, by position in "Hackathon Images (1).zip".
// Written by our team from looking at each photo (labels marked "verify" in the note carry no facts).
// Used as the offline stand-in for the vision model and as fixtures for the evaluation.
// Fact ids: fuseType, board, meterType, meterReading, fuseRating, tile, roofRisk, halfTimbered, hotWater, heating, existingPV, solarThermal, wallboxPresent.
// Audited on 12 December against every photo at full size: 9 labels corrected (14, 18, 21, 22, 23, 26, 36, 38, 43, 44).
export const photoLabels = [
 {
  "file": "Gemini_Generated_Image_n3dyrxn3dyrxn3dy.jpeg",
  "role": "tile",
  "slots": [],
  "facts": {
   "tile": "Beaver tail"
  },
  "quality": [],
  "note": "beaver tail tiles seen from a window"
 },
 {
  "file": "Gemini_Generated_Image_pg4729pg4729pg47.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "side path along the house"
 },
 {
  "file": "Gemini_Generated_Image_7fn4l17fn4l17fn4.jpeg",
  "role": "meter",
  "slots": [],
  "facts": {
   "meterType": "Digital",
   "meterReading": "48312.7"
  },
  "quality": [],
  "note": "close-up display 1.8.0 48312.7 kWh"
 },
 {
  "file": "Gemini_Generated_Image_fyapcnfyapcnfyap.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [
   {
    "en": "A finger covers part of the photo. Retake it with a clear lens.",
    "de": "Ein Finger verdeckt das Bild. Erneut fotografieren."
   },
   {
    "en": "Glare hides part of the subject. Change the angle and retake the photo.",
    "de": "Spiegelung verdeckt das Motiv. Winkel ändern und erneut fotografieren."
   }
  ],
  "note": "bad photo: finger in frame and sun glare"
 },
 {
  "file": "Gemini_Generated_Image_o3qo1so3qo1so3qo.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "narrow side passage with bin"
 },
 {
  "file": "Gemini_Generated_Image_sevd9xsevd9xsevd.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Circuit breakers",
   "meterType": "Digital"
  },
  "quality": [],
  "note": "modern cabinet in basement"
 },
 {
  "file": "Gemini_Generated_Image_qodve7qodve7qodv.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "lawn strip next to fence"
 },
 {
  "file": "Gemini_Generated_Image_qsucfrqsucfrqsuc.jpeg",
  "role": "tile",
  "slots": [],
  "facts": {
   "tile": "Beaver tail"
  },
  "quality": [],
  "note": "beaver tail tiles with roof hook"
 },
 {
  "file": "Gemini_Generated_Image_6rqpx36rqpx36rqp.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "front view from street"
 },
 {
  "file": "Gemini_Generated_Image_b30evsb30evsb30e.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "basement room with old boiler (verify fuel)"
 },
 {
  "file": "Gemini_Generated_Image_89lk0k89lk0k89lk.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "flat gravel roof"
 },
 {
  "file": "Gemini_Generated_Image_r6syotr6syotr6sy.jpeg",
  "role": "meter",
  "slots": [],
  "facts": {
   "meterType": "Digital",
   "meterReading": "48312.7"
  },
  "quality": [],
  "note": "display 1.8.0 48312.7 kWh (same meter as photo 2)"
 },
 {
  "file": "Gemini_Generated_Image_djus69djus69djus.jpeg",
  "role": "",
  "slots": [
   "Wall penetration, outside"
  ],
  "facts": {},
  "quality": [],
  "note": "outside wall with basement window and cable"
 },
 {
  "file": "Gemini_Generated_Image_5cq8xi5cq8xi5cq8.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "side of house, lawn, neighbour house visible"
 },
 {
  "file": "Gemini_Generated_Image_lzqddulzqddulzqd.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "heating": "Gas",
   "hotWater": "Hot water storage tank"
  },
  "quality": [],
  "note": "wall-hung gas boiler, expansion vessel, storage tank below"
 },
 {
  "file": "Gemini_Generated_Image_g965f0g965f0g965.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "rear view, red tiles"
 },
 {
  "file": "Gemini_Generated_Image_dick59dick59dick.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Circuit breakers",
   "board": "Plastic or metal",
   "meterType": "Digital"
  },
  "quality": [],
  "note": "modern cabinet: digital meter and MCBs"
 },
 {
  "file": "Gemini_Generated_Image_x5hsetx5hsetx5hs.jpeg",
  "role": "tile",
  "slots": [],
  "facts": {
   "tile": "Frankfurt pan tile"
  },
  "quality": [],
  "note": "concrete tiles from the eaves (verify tile type)"
 },
 {
  "file": "Gemini_Generated_Image_rmd9u5rmd9u5rmd9.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Circuit breakers",
   "board": "Plastic or metal",
   "meterType": "Digital"
  },
  "quality": [],
  "note": "hallway wall cabinet: digital meter and circuit breakers"
 },
 {
  "file": "Gemini_Generated_Image_hsizg1hsizg1hsiz.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Screw-in fuses",
   "board": "Wooden board",
   "meterType": "Ferraris (rotating disc)"
  },
  "quality": [],
  "note": "old cabinet: wooden board, Ferraris meter, screw fuses"
 },
 {
  "file": "Gemini_Generated_Image_jqbxgmjqbxgmjqbx.jpeg",
  "role": "fuse",
  "slots": [],
  "facts": {
   "fuseRating": "3 × 35 A"
  },
  "quality": [],
  "note": "house connection box labelled 3 x 35 A"
 },
 {
  "file": "Gemini_Generated_Image_ts3bdcts3bdcts3b.jpeg",
  "role": "",
  "slots": [
   "Wall penetration, inside"
  ],
  "facts": {},
  "quality": [],
  "note": "basement corner with pipe and pencil cross: wall penetration inside"
 },
 {
  "file": "Gemini_Generated_Image_299wuk299wuk299w.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Circuit breakers",
   "board": "Plastic or metal",
   "meterType": "Ferraris (rotating disc)"
  },
  "quality": [],
  "note": "plastic cabinet in basement corner: Ferraris meter, main switch, circuit breakers"
 },
 {
  "file": "Gemini_Generated_Image_1q04fs1q04fs1q04.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {
   "existingPV": "Yes"
  },
  "quality": [],
  "note": "eight PV modules on the roof, cells visible"
 },
 {
  "file": "Gemini_Generated_Image_nae5z2nae5z2nae5.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "wooden terrace with covered furniture"
 },
 {
  "file": "Gemini_Generated_Image_j2dsl7j2dsl7j2ds.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {
   "roofRisk": "Possible fibre cement"
  },
  "quality": [],
  "note": "corrugated fibre cement roof: possible asbestos"
 },
 {
  "file": "Gemini_Generated_Image_dp3avydp3avydp3a.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "hotWater": "Hot water storage tank",
   "heating": "Gas"
  },
  "quality": [],
  "note": "cluttered basement: gas boiler and tank"
 },
 {
  "file": "Gemini_Generated_Image_qonin4qonin4qoni.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {
   "halfTimbered": "Yes"
  },
  "quality": [],
  "note": "half-timbered house: check heritage protection"
 },
 {
  "file": "Gemini_Generated_Image_2lwd9u2lwd9u2lwd.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "heating": "Oil"
  },
  "quality": [],
  "note": "oil tanks and oil boiler"
 },
 {
  "file": "Gemini_Generated_Image_a7y88la7y88la7y8.jpeg",
  "role": "meter",
  "slots": [],
  "facts": {
   "fuseType": "Screw-in fuses",
   "meterType": "Ferraris (rotating disc)"
  },
  "quality": [],
  "note": "Ferraris meter close-up with screw fuses, reading 27519"
 },
 {
  "file": "Gemini_Generated_Image_1l7ird1l7ird1l7i.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Screw-in fuses",
   "board": "Wooden board",
   "meterType": "Ferraris (rotating disc)"
  },
  "quality": [],
  "note": "old cabinet open: wooden board, Ferraris meter, four screw-in fuses"
 },
 {
  "file": "Gemini_Generated_Image_vytndzvytndzvytn.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "hotWater": "Instantaneous water heater"
  },
  "quality": [],
  "note": "instantaneous water heater under a sink"
 },
 {
  "file": "Gemini_Generated_Image_63anpk63anpk63an.jpeg",
  "role": "",
  "slots": [
   "Heat pump location outdoors"
  ],
  "facts": {},
  "quality": [],
  "note": "overgrown side garden next to conservatory"
 },
 {
  "file": "Gemini_Generated_Image_boe3nlboe3nlboe3.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "side/rear view with garden"
 },
 {
  "file": "Gemini_Generated_Image_qej4l7qej4l7qej4.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Circuit breakers",
   "board": "Plastic or metal",
   "meterType": "Digital"
  },
  "quality": [],
  "note": "modern full cabinet, door open"
 },
 {
  "file": "Gemini_Generated_Image_dojgfxdojgfxdojg.jpeg",
  "role": "meter",
  "slots": [],
  "facts": {
   "meterType": "Digital"
  },
  "quality": [
   {
    "en": "Glare hides part of the subject. Change the angle and retake the photo.",
    "de": "Spiegelung verdeckt das Motiv. Winkel ändern und erneut fotografieren."
   }
  ],
  "note": "digital meter close-up with bright glare on display"
 },
 {
  "file": "Gemini_Generated_Image_lqvh9llqvh9llqvh.jpeg",
  "role": "",
  "slots": [],
  "facts": {
   "wallboxPresent": "Yes"
  },
  "quality": [],
  "note": "garage with wallbox and car"
 },
 {
  "file": "Gemini_Generated_Image_3pcwxa3pcwxa3pcw.jpeg",
  "role": "",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "basement corridor (access route for indoor unit)"
 },
 {
  "file": "Gemini_Generated_Image_7y7qae7y7qae7y7q.jpeg",
  "role": "",
  "slots": [
   "Photos of the solar thermal system"
  ],
  "facts": {
   "solarThermal": "Yes"
  },
  "quality": [],
  "note": "two flat-plate solar thermal collectors on the roof"
 },
 {
  "file": "Gemini_Generated_Image_xue694xue694xue6.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "hotWater": "Hot water storage tank",
   "heating": "Gas"
  },
  "quality": [],
  "note": "gas boiler with hot water storage tank, small second meter on the right wall"
 },
 {
  "file": "Gemini_Generated_Image_2ev91n2ev91n2ev9.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "street view, large tree in front: shading"
 },
 {
  "file": "Gemini_Generated_Image_ud0zlwud0zlwud0z.jpeg",
  "role": "tile",
  "slots": [],
  "facts": {
   "tile": "Frankfurt pan tile"
  },
  "quality": [],
  "note": "concrete pantiles with ladder (verify tile type)"
 },
 {
  "file": "Gemini_Generated_Image_g9h527g9h527g9h5.jpeg",
  "role": "fuse",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "house connection box open, three fuse holders"
 },
 {
  "file": "Gemini_Generated_Image_n1y805n1y805n1y8.jpeg",
  "role": "",
  "slots": [
   "Photos of the solar thermal system"
  ],
  "facts": {
   "solarThermal": "Yes"
  },
  "quality": [],
  "note": "two flat-plate solar thermal collectors, pipes visible"
 },
 {
  "file": "Gemini_Generated_Image_jjtt1yjjtt1yjjtt.jpeg",
  "role": "cabinet",
  "slots": [],
  "facts": {
   "fuseType": "Screw-in fuses and circuit breakers",
   "meterType": "Digital",
   "board": "Wooden board"
  },
  "quality": [],
  "note": "wooden board with two meters (Ferraris and digital), screw fuses plus breakers"
 },
 {
  "file": "Gemini_Generated_Image_z587n9z587n9z587.jpeg",
  "role": "fuse",
  "slots": [],
  "facts": {},
  "quality": [
   {
    "en": "The image is too dark to read. Add light and retake the photo.",
    "de": "Das Bild ist zu dunkel. Mit mehr Licht erneut fotografieren."
   }
  ],
  "note": "dark basement, house connection box on wall"
 },
 {
  "file": "Gemini_Generated_Image_y6e1xey6e1xey6e1.jpeg",
  "role": "heating",
  "slots": [],
  "facts": {
   "heating": "Gas"
  },
  "quality": [],
  "note": "combi boiler in a kitchen cupboard: no tank"
 },
 {
  "file": "Gemini_Generated_Image_lvx4omlvx4omlvx4.jpeg",
  "role": "roof",
  "slots": [],
  "facts": {},
  "quality": [],
  "note": "front view"
 }
]

export const labelByFile = Object.fromEntries(photoLabels.map((label, index) => [label.file, { ...label, index }]))
