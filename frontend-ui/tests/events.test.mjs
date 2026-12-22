import test from 'node:test'
import assert from 'node:assert/strict'
import { hasOpenDay, relatedRoutes, schedule } from '../src/eventUtils.ts'

test('closed weekdays start on Monday and the final day is inclusive', () => {
  const sunday = { start_date: '2027-01-03', end_date: '2027-01-03', closed_days: [6] }
  assert.equal(hasOpenDay(sunday), false)
  assert.equal(hasOpenDay({ ...sunday, end_date: '2027-01-04' }), true)
  assert.equal(hasOpenDay({ ...sunday, end_date: '2027-01-04', closed_days: [0, 6] }), false)
})

test('local dates do not shift and midnight is a valid start', () => {
  const period = { start_date: '2026-12-31', end_date: '2027-01-01' }
  assert.match(schedule(period), /31 декабря 2026.*1 января 2027/)
  assert.match(schedule({ ...period, end_date: period.start_date, start_time: '00:00:00' }), /^31 декабря 2026.* · 00:00$/)
})

test('prioritize the actual venue and distinguish other routes in the area', () => {
  const route = (id, region_id) => ({ stops: [{ attraction: { id, region_id } }] })
  const a = route(4, 8), b = route(5, 8), c = route(6, 9)
  assert.deepEqual(relatedRoutes([a,b,c], { attraction_id: 5, region_id: 8 }), { exact: true, routes: [b] })
  assert.deepEqual(relatedRoutes([a,b,c], { attraction_id: null, region_id: 8 }), { exact: false, routes: [a,b] })
})
