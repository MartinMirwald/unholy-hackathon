// "More sources" beyond the visit: public data about the address, so the checklist can be prefilled
// with facts the homeowner may not know. First source: the Bavarian monument register (BLfD), which
// answers the checklist item "Is the building listed (heritage protection)?".
// The result is a hint, never a ruling: only the monument authority decides, so the answer is prefilled
// and a person confirms it. Works for addresses in Bavaria; elsewhere it says so.
//   Address search: Photon (komoot, OpenStreetMap data) · https://photon.komoot.io
//   Monuments: Bayerisches Landesamt für Denkmalpflege, open WMS · https://geoservices.bayern.de/od/wms/gdi/v1/denkmal

const PHOTON = 'https://photon.komoot.io/api/'
const MONUMENTS = 'https://geoservices.bayern.de/od/wms/gdi/v1/denkmal'
const WINDOW = 0.0002 // degrees around the point: about 44 m north-south, 30 m east-west at 48° N; the centre pixel is queried

/** Parse the plain-text GetFeatureInfo answer of the monument service into hits. */
export function parseMonumentInfo(text) {
  const hits = []
  for (const layer of String(text ?? '').split(/^Layer '/m).slice(1)) {
    const kind = layer.startsWith('bauensemble') ? 'ensemble' : 'listed'
    for (const feature of layer.split(/^Feature \d+:\s*$/m).slice(1)) {
      const value = key => feature.match(new RegExp('^' + key + " = '([^\\n]*?)'\\s*$", 'm'))?.[1]?.trim() || null
      hits.push({ kind, id: value('aktennummer'), name: value('tradobjbez') || value('bezeichnung') || value('funktion'), address: value('adresse') })
    }
  }
  return hits
}

async function get(url, type) {
  const response = await fetch(url, { headers: { 'User-Agent': 'reonic-site-visit-copilot (hackathon prototype)' }, signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return type === 'json' ? response.json() : response.text()
}

/** Look an address up. Returns { status: 'listed' | 'ensemble' | 'none' | 'outside' | 'unknown', label, hits }. */
export async function lookupAddress(address, fetchers = { get }) {
  const query = String(address ?? '').trim().slice(0, 200)
  if (query.length < 5) return { status: 'unknown', label: null, hits: [], note: 'Enter a street address.' }
  const found = await fetchers.get(PHOTON + '?' + new URLSearchParams({ q: query, limit: '1', lang: 'de' }), 'json')
  const feature = found.features?.[0]
  if (!feature) return { status: 'unknown', label: null, hits: [], note: 'The address was not found.' }
  const p = feature.properties
  const [lon, lat] = feature.geometry.coordinates
  const label = [[p.street, p.housenumber].filter(Boolean).join(' ') || p.name, [p.postcode, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  // A street or a town without a house number is a point somewhere on it, not this building.
  if (!p.housenumber) return { status: 'unknown', label, hits: [], note: 'House number not found. Enter street, number and town.' }
  if (p.state !== 'Bayern' || p.countrycode && p.countrycode !== 'DE') return { status: 'outside', label, hits: [], note: 'The monument register used here covers Bavaria only.' }
  const info = await fetchers.get(MONUMENTS + '?' + new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetFeatureInfo', LAYERS: 'einzeldenkmalO,bauensembleO', QUERY_LAYERS: 'einzeldenkmalO,bauensembleO',
    SRS: 'EPSG:4326', BBOX: [lon - WINDOW, lat - WINDOW, lon + WINDOW, lat + WINDOW].join(','), WIDTH: '81', HEIGHT: '81', X: '40', Y: '40',
    INFO_FORMAT: 'text/plain', FEATURE_COUNT: '10',
  }), 'text')
  const hits = parseMonumentInfo(info)
  const status = hits.some(hit => hit.kind === 'listed') ? 'listed' : hits.length ? 'ensemble' : 'none'
  // The register lists known monuments only: no entry is weak evidence, never a ruling.
  return { status, label, hits, precise: true, ...(status === 'none' ? { note: 'No entry at this point. The register lists known monuments only.' } : {}),
    attribution: 'Monuments: © Bayerisches Landesamt für Denkmalpflege, CC BY-ND 4.0 · Address: Photon, © OpenStreetMap contributors (ODbL)' }
}
