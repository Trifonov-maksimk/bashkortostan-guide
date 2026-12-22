import test from 'node:test'
import assert from 'node:assert/strict'
import { achievements, coverage, matchesFilter } from '../src/passport.ts'

const passport = { places: 190, total_districts: 54, districts: 53, cities: 9, shikhans: 2, published_photos: 9 }
const data = { visited: [1], favorites: [1, 2], wanted: [2], passport }

test('award thresholds use distinct places, the three shikhans and published photos', () => {
  const badges = achievements(data)
  assert.equal(badges.length, 6)
  assert.deepEqual(badges.filter(b => b.earned).map(b => b.icon), ['step'])
  const full = {
    visited: Array.from({ length: 50 }, (_, i) => i + 1),
    passport: { ...passport, districts: 54, cities: 10, shikhans: 3, published_photos: 10 },
  }
  assert.equal(achievements(full).filter(b => b.earned).length, 6)
  assert.equal(achievements({ ...full, visited: full.visited.slice(1) }).filter(b => b.earned).length, 5)
  assert.equal(achievements({ ...data, visited: [] }).filter(b => b.earned).length, 0)
})

test('map lists overlap, a favorite does not imply a visit', () => {
  const ids = filter => [1, 2, 3].filter(id => matchesFilter(data, filter, id))
  assert.deepEqual(ids('visited'), [1])
  assert.deepEqual(ids('unseen'), [2, 3])
  assert.deepEqual(ids('wanted'), [2])
  assert.deepEqual(ids('favorites'), [1, 2])
  assert.deepEqual(ids('all'), [1, 2, 3])
})

test('coverage is based on the active catalog and never rounds up to completion', () => {
  assert.equal(coverage(data), 0.5)
  assert.equal(coverage({ visited: [1], passport: { places: 1 } }), 100)
  assert.equal(coverage({ visited: [], passport: { places: 0 } }), 0)
})
