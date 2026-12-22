import test from 'node:test'
import assert from 'node:assert/strict'
import { nearby } from '../src/nearby.ts'

test('radius is measured in km, sorted and excludes missing and inactive places', () => {
  const origin = { latitude: 54, longitude: 56 }
  const sites = [54.06, 54.02, null, 54.01, 55].map((latitude, i) => ({
    id: i, name: 'Озеро', latitude, longitude: 56, is_active: i !== 3,
  }))
  assert.deepEqual(nearby(sites, origin, 5).map(v => v.place.id), [1])
  assert.deepEqual(nearby(sites, origin, 10).map(v => v.place.id), [1, 0])
  assert.ok(Math.abs(nearby(sites, origin, 100)[0].metres - 2224) < 2)
})
