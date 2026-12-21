import test from 'node:test'
import assert from 'node:assert/strict'
import { destinations, sharedTrip, readSharedTrip } from '../src/navigation.ts'

const points = [
  { latitude: 54.71, longitude: 55.95 },
  { latitude: 54.74, longitude: 56.03 },
  { latitude: 54.8, longitude: 56.2 },
]

test('coordinates are ordered for each provider and preference does not hide alternatives', () => {
  const [nav, gis, maps] = destinations(points, 'auto', 'navigator')
  assert.equal(nav.url, 'yandexnavi://build_route_on_map?lat_from=54.71&lon_from=55.95&lat_to=54.8&lon_to=56.2&lat_via_0=54.74&lon_via_0=56.03')
  assert.equal(decodeURI(gis.url), 'https://2gis.ru/directions/points/55.95,54.71|56.03,54.74|56.2,54.8')
  assert.equal(new URL(maps.url).searchParams.get('rtext'), '54.71,55.95~54.74,56.03~54.8,56.2')
  assert.equal(new URL(maps.url).searchParams.get('rtt'), 'auto')
})

test('place links use current location, pedestrian mode excludes automotive navigator', () => {
  const [maps, gis] = destinations(points.slice(0, 1), 'pedestrian', 'yandex')
  assert.equal(new URL(maps.url).searchParams.get('rtext'), '~54.71,55.95')
  assert.equal(new URL(maps.url).searchParams.get('rtt'), 'pd')
  assert.equal(decodeURI(gis.url), 'https://2gis.ru/directions/tab/pedestrian/points/|55.95,54.71')
  assert.equal(destinations(points, 'pedestrian', 'navigator').length, 2)
  assert.equal(destinations([points[0]], 'auto')[2].url, 'yandexnavi://build_route_on_map?lat_to=54.71&lon_to=55.95')
})

test('all 15 points survive 2GIS splitting and Navigator numbering', () => {
  const trip = Array.from({ length: 15 }, (_, i) => ({ latitude: 54, longitude: 55 + i / 10 }))
  const gis = n => destinations(trip.slice(0, n), 'auto').filter(l => l.id === '2gis')
  assert.equal(gis(10).length, 1)
  for (const count of [11, 15]) {
    const [first, second] = gis(count).map(l => decodeURI(l.url).split('/points/')[1].split('|'))
    assert.equal(first.length, 10)
    assert.equal(first.at(-1), second[0])
    assert.deepEqual([...first, ...second.slice(1)], trip.slice(0, count).map(p => p.longitude + ',54'))
  }
  const nav = destinations(trip, 'auto', 'navigator')[0]
  assert.equal(new URL(nav.url).searchParams.get('lon_via_12'), '56.3')
})

test('shared copy keeps ordered stops and mode without private fields', () => {
  const url = new URL(sharedTrip('https://example.org', 'pedestrian', [
    { attraction_id: 19, notes: 'private' }, { ...points[1], name: 'private' }, { attraction_id: 19 },
  ]))
  assert.equal(url.pathname, '/routes/new')
  assert.ok(!url.href.includes('private'))
  assert.equal(url.search, '')
  const plan = readSharedTrip(url.hash)
  assert.equal(plan.travel_mode, 'pedestrian')
  assert.deepEqual(plan.stops, [{ attraction_id: 19 }, { ...points[1], name: 'Точка 2' }, { attraction_id: 19 }])
})

test('rejects incomplete or invalid destinations and malformed shared plans', () => {
  for (const hash of ['#v1:auto:1', '#v1:bad:1;2', '#v1:auto:0;1', '#v1:auto:1;78,123', '#v1:auto:' + '1;2;'.repeat(8) + '3']) {
    assert.throws(() => readSharedTrip(hash))
  }
  assert.deepEqual(destinations([], 'auto'), [])
  assert.deepEqual(destinations([{ latitude: NaN, longitude: 55 }], 'auto'), [])
})
