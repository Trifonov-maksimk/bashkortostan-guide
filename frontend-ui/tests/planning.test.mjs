import test from 'node:test'
import assert from 'node:assert/strict'
import { destination, gpx, inRegion, resolveStops, tripTime } from '../src/planning.ts'
import { readSharedTrip, sharedTrip } from '../src/navigation.ts'

const place = { id: 7, name: 'Гора & озеро', latitude: 54, longitude: 56, duration_minutes: 25,
  parking_latitude: 54.001, parking_longitude: 56.001, trailhead_latitude: 54.002, trailhead_longitude: 56.002 }
const stops = [{ attraction_id: 7 }, { latitude: 55, longitude: 56, name: 'Точка' }]

test('mode selects a complete pair, falling back to the attraction', () => {
  assert.deepEqual(destination(place, 'auto').point, { latitude: 54.001, longitude: 56.001 })
  assert.deepEqual(destination(place, 'pedestrian').point, { latitude: 54.002, longitude: 56.002 })
  assert.deepEqual(destination({ ...place, parking_latitude: null }, 'auto').point, { latitude: 54, longitude: 56 })
  assert.equal(destination(undefined, 'auto').point, null)
  assert.ok(inRegion(place))
  assert.ok(!inRegion({ ...place, latitude: 60 }))
})

test('estimate counts missing visits separately and preserves explicit zero', () => {
  const visits = resolveStops(stops, [place], 'auto')
  assert.deepEqual(tripTime(visits, 81), { total: 1581, visiting: 1500, missing: 1 })
  const timed = stops.map((s, i) => ({ ...s, visit_minutes: i * 5 }))
  const copy = readSharedTrip(new URL(sharedTrip('https://example.org', 'auto', timed)).hash)
  assert.deepEqual(tripTime(resolveStops(copy.stops, [place], 'auto'), 81), { total: 381, visiting: 300, missing: 0 })
  for (const bad of ['-1', '1441', '2.5', '0@8', '']) assert.throws(() => readSharedTrip('#v1:auto:1@' + bad + ';2'))
})

test('GPX keeps requested waypoints separate from the road, escapes XML and orders axes', () => {
  const visits = resolveStops(stops, [place], 'auto')
  const path = { route: { geometry: { coordinates: [[56.1, 54.1], [56.2, 54.2], [56.3, 54.3]] } } }
  const file = gpx('Я <ты>\u0000', visits, path)
  assert.ok(file.includes('Я &lt;ты&gt;</name>'))
  assert.ok(file.includes('<wpt lat="54.001" lon="56.001"><name>1. Гора &amp; озеро · Парковка</name>'))
  assert.equal(file.match(/<trkpt /g).length, 3)
  assert.ok(file.includes('<trkpt lat="54.2" lon="56.2"/>'))
  assert.throws(() => gpx('', [{ point: null }], path))
})
