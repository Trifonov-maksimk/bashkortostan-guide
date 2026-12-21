import test from 'node:test'
import assert from 'node:assert/strict'
import { readPreview, resolveScene, seasonInUfa, seasons, weatherLabels } from '../src/seasons.ts'

const fog = { mode: 'fog', temperature: -16, observed_at: '2026-12-26T08:00:00Z' }

test('winter fog and all other observations keep their local season', () => {
  for (const [month, season] of [['01', 'winter'], ['04', 'spring'], ['06', 'summer'], ['09', 'autumn']]) {
    for (const mode of Object.keys(weatherLabels)) {
      const data = { ...fog, mode, observed_at: '2026-' + month + '-10T08:00:00Z' }
      assert.deepEqual(resolveScene(data, {}), { mode, season, preview: false })
    }
  }
})

test('Ufa midnight, cold transition months and missing observations', () => {
  assert.equal(seasonInUfa(new Date('2026-11-30T18:59:59Z'), 5), 'autumn')
  assert.equal(seasonInUfa(new Date('2026-11-30T19:00:00Z'), 5), 'winter')
  assert.equal(seasonInUfa(new Date('2026-11-10'), 0), 'winter')
  assert.equal(seasonInUfa(new Date('2026-03-10'), -1), 'winter')
  assert.equal(seasonInUfa(new Date('2026-03-10'), 1), 'spring')
  assert.deepEqual(resolveScene(null, {}, new Date('2026-12-10')),
    { mode: undefined, season: 'winter', preview: false })
})

test('preview can change just one setting or select any mode and season', () => {
  for (const season of Object.keys(seasons)) {
    for (const mode of Object.keys(weatherLabels)) {
      assert.deepEqual(resolveScene(fog, readPreview(season + ':' + mode)), { season, mode, preview: true })
    }
  }
  assert.equal(resolveScene(fog, readPreview('spring:')).mode, 'fog')
  assert.equal(resolveScene(fog, readPreview(':rain')).season, 'winter')
  assert.equal(resolveScene(fog, readPreview('bad:constructor')).preview, false)
  assert.equal(resolveScene(fog, readPreview(null)).preview, false)
})

test('legacy preview selections still work', () => {
  assert.deepEqual(readPreview('winterClear'), { season: 'winter', mode: 'clear' })
  assert.deepEqual(readPreview('clear'), { season: 'summer', mode: 'clear' })
  assert.deepEqual(resolveScene(fog, readPreview('rain')), { season: 'winter', mode: 'rain', preview: true })
})
