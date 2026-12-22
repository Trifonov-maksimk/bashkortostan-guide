import test from 'node:test'
import assert from 'node:assert/strict'
import { activity, along, filterFacilities } from '../src/facilities.ts'

const route = coordinates => ({
  route: { geometry: { coordinates } },
  waypoints: [coordinates[0],coordinates.at(-1)].map(location => ({ location })),
})
const cafe = { id: 4, name: 'Встреча', region_id: 2, latitude: 54, longitude: 55.5, kind: 'cafe' }
const fuel = { id: 5, name: null, region_id: 1, latitude: 54.001, longitude: 55.5, kind: 'fuel' }

test('search measures distance to the road between stops, not the nearest endpoint', () => {
  const straight = route([[55,54],[56,54]])
  const hits = along([fuel,cafe],200,straight)
  assert.deepEqual(hits.map(h => h.item.id),[4,5])
  assert.ok(hits[0].metres < .001)
  assert.ok(hits[1].metres > 110 && hits[1].metres < 112)
  assert.equal(hits[1].before,1)
  const detour = route([[55,54],[55,54.2],[56,54.2],[56,54]])
  assert.equal(along([cafe],500,detour).length,0)
})

test('long, repeated geometry with a stop at a block boundary keeps the finish', () => {
  const coords = Array.from({ length:101 },(_,i) => [55 + i/100,54])
  coords.splice(12,0,coords[12])
  const line = route(coords)
  line.waypoints.splice(1,0,{ location:coords[48] })
  assert.equal(along([cafe],10,line)[0].before,2)
  const between = { ...cafe, longitude: (coords[47][0]+coords[48][0])/2 }
  assert.equal(along([between],10,line)[0].before,1)
})

test('nearby search, district filtering and travel stops keep exact coordinates', () => {
  const hits = along([cafe,fuel],100,undefined,cafe)
  assert.equal(hits.length,1)
  const regions = [{ id:1, name:'Район' },{ id:2, parent_id:1, name:'Город' }]
  const all = along([cafe,fuel],100)
  assert.equal(filterFacilities(all,regions,'cafe',1,'ГОРОД').length,1)
  assert.equal(filterFacilities(all,regions,'fuel',2,'').length,0)
  assert.equal(filterFacilities(all,regions,'',0,'АЗС').length,1)
  const stop = activity(fuel)
  assert.deepEqual(stop.point,{ latitude:54.001,longitude:55.5 })
  assert.match(stop.title,/АЗС/)
  assert.equal(stop.minutes,10)
  assert.equal(stop.place_id,undefined)
})

test('the last stop of a loop remains the finish when inserting a detour', () => {
  const loop = route([[55,54],[56,54],[56,55],[55,55],[55,54]])
  loop.waypoints.splice(1,0,{ location:[56,55] })
  const site = { ...cafe, latitude:55 }
  assert.equal(along([site],10,loop)[0].before,2)
})
