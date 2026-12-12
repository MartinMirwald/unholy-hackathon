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
  // The geocoder may answer with the nearest number it knows. Another house is not this house.
  const asked = query.match(/\b\d+\s?[a-z]?\b/i)?.[0]?.replace(/\s/g, '').toLowerCase()
  if (p.housenumber && asked && !query.toLowerCase().replace(/\s/g, '').includes(String(p.housenumber).replace(/\s/g, '').toLowerCase())) return { status: 'unknown', label, hits: [], note: 'The address search answered with house number ' + p.housenumber + ', not the one entered.' }
  if (!p.housenumber) return { status: 'unknown', label, hits: [], note: 'House number not found. Enter street, number and town.' }
  if (p.state !== 'Bayern' || p.countrycode && p.countrycode !== 'DE') return { status: 'outside', label, hits: [], lat, lon, note: 'The monument register used here covers Bavaria only.' }
  const info = await fetchers.get(MONUMENTS + '?' + new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetFeatureInfo', LAYERS: 'einzeldenkmalO,bauensembleO', QUERY_LAYERS: 'einzeldenkmalO,bauensembleO',
    SRS: 'EPSG:4326', BBOX: [lon - WINDOW, lat - WINDOW, lon + WINDOW, lat + WINDOW].join(','), WIDTH: '81', HEIGHT: '81', X: '40', Y: '40',
    INFO_FORMAT: 'text/plain', FEATURE_COUNT: '10',
  }), 'text')
  const hits = parseMonumentInfo(info)
  const status = hits.some(hit => hit.kind === 'listed') ? 'listed' : hits.length ? 'ensemble' : 'none'
  // The register lists known monuments only: no entry is weak evidence, never a ruling.
  return { status, label, hits, lat, lon, precise: true, ...(status === 'none' ? { note: 'No entry at this point. The register lists known monuments only.' } : {}),
    attribution: 'Monuments: © Bayerisches Landesamt für Denkmalpflege, CC BY-ND 4.0 · Address: Photon, © OpenStreetMap contributors (ODbL)' }
}

// Second source: OpenStreetMap building outlines (Overpass API). It answers "How far is the heat pump's
// location from neighbouring buildings?" as a hint. The catch is stated wherever it is shown: the map
// gives house wall to neighbour wall, the outdoor unit may stand closer. A measurement on site wins.
//   Data: © OpenStreetMap contributors, ODbL 1.0 · https://overpass-api.de/api/interpreter
export const OVERPASS = 'https://overpass-api.de/api/interpreter'
const NOT_A_NEIGHBOUR = new Set(['garage', 'garages', 'shed', 'carport', 'roof', 'hut', 'greenhouse', 'construction', 'ruins'])
const BUCKETS = [[5, '< 5 m'], [10, '5-10 m'], [20, '10-20 m'], [50, '20-50 m'], [Infinity, 'Detached (> 50 m)']]
const PROPERTY = { detached: 'Single-family house', semidetached_house: 'Semi-detached house', apartments: 'Multi-family house' }
const RADIUS = 70 // metres: a 50 m gap plus half a house, so "> 50 m" can be said

export const overpassQuery = (lat, lon) => `[out:json][timeout:10];way["building"](around:${RADIUS},${lat.toFixed(6)},${lon.toFixed(6)});out geom;`

// Local metres around the point (error below 0.1 % at 70 m).
const toXY = (lat0, lon0) => ({ lat, lon }) => [(lon - lon0) * 111320 * Math.cos(lat0 * Math.PI / 180), (lat - lat0) * 111320]
function inside([x, y], ring) {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit
  }
  return hit
}
function pointToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}
const ringToRing = (a, b) => Math.min(
  ...a.map(point => Math.min(...b.slice(1).map((next, k) => pointToSegment(point, b[k], next)))),
  ...b.map(point => Math.min(...a.slice(1).map((next, k) => pointToSegment(point, a[k], next)))))

/** Overpass JSON -> what the map says about the house at (lat, lon). */
export function parseNeighbours(json, lat, lon) {
  const xy = toXY(lat, lon)
  const ways = (json?.elements || []).filter(element => element.type === 'way' && element.geometry?.length > 3)
    .map(element => ({ id: element.id, tags: element.tags || {}, ring: element.geometry.map(xy) }))
  // The address point often sits at the entrance, just outside the outline: allow 8 m, never more.
  const toPoint = way => Math.min(...way.ring.slice(1).map((next, k) => pointToSegment([0, 0], way.ring[k], next)))
  const home = ways.find(way => inside([0, 0], way.ring)) ||
    ways.map(way => ({ way, d: toPoint(way) })).filter(({ way, d }) => d < 8 && !NOT_A_NEIGHBOUR.has(way.tags.building)).sort((a, b) => a.d - b.d)[0]?.way
  if (!home) return { status: 'unknown', note: 'No building outline at this point on the map.' }
  // Small outlines (a garage or shed mapped as a plain building) are not a neighbouring house.
  const area = ring => Math.abs(ring.slice(1).reduce((sum, [x, y], k) => sum + ring[k][0] * y - x * ring[k][1], 0)) / 2
  const others = ways.filter(way => way !== home && !NOT_A_NEIGHBOUR.has(way.tags.building) && area(way.ring) >= 40)
    .map(way => ({ ...way, metres: ringToRing(home.ring, way.ring) })).sort((a, b) => a.metres - b.metres)
  const metres = others[0] ? Math.round(others[0].metres * 10) / 10 : null
  return { status: 'found', metres, bucket: BUCKETS.find(([max]) => (metres ?? Infinity) < max)[1], touching: others.filter(way => way.metres < 0.5).length,
    propertyType: PROPERTY[home.tags.building] || null, osmId: home.id }
}

async function post(url, body) {
  const response = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: body }), headers: { 'User-Agent': 'reonic-site-visit-copilot (hackathon prototype)' }, signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  return response.json()
}

export async function lookupNeighbours({ lat, lon }, fetchers = { post }) {
  return parseNeighbours(await fetchers.post(OVERPASS, overpassQuery(lat, lon)), lat, lon)
}

/** Everything public data says about the address. A source that does not answer leaves the others standing. */
export async function lookupSite(address, fetchers = { get, post }) {
  const found = await lookupAddress(address, fetchers)
  if (found.lat == null) return found
  try { found.neighbours = await lookupNeighbours(found, fetchers) } catch { found.neighbours = { status: 'unknown', note: 'The building map did not answer.' } }
  found.attribution = [found.attribution, 'Building outlines: © OpenStreetMap contributors (ODbL)'].filter(Boolean).join(' · ')
  return found
}
