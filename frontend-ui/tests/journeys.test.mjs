import test from 'node:test'
import assert from 'node:assert/strict'
import { atEvent, atPlace, blank, calculate, dayAt, emptyDay, fare, importRoute, lastDay, packing, phase, routesFor, span } from '../src/journeys.ts'
import { calendar, sharedPlan } from '../src/journeyExport.ts'

const place = { id: 10, name: 'Музей', latitude: 54.7, longitude: 55.9, ticket_price: '300 ₽ (взрослый)', duration_minutes: 90,
  category: { name: 'Музеи' }, visit_info: { closed_days: [0] } }
const event = { id: 8, name: 'Премьера', start_date: '2027-01-04', end_date: '2027-01-04', start_time: '10:00:00',
  closed_days: [], price: 'от 250 ₽', attraction: place, venue: 'Зал, Уфа', status: 'published' }
const catalog = { events: [event], places: [place] }
const origin = { title: 'Дом', point: { latitude: 54.1, longitude: 56.1 }, minutes: 0 }

test('calendar math, phases and seasonal checklist work across month and year boundaries', () => {
  const j = blank('2026-12-31')
  j.days.push(emptyDay())
  assert.equal(lastDay(j), '2027-01-01')
  assert.equal(dayAt('2028-02-28',1),'2028-02-29')
  assert.equal(span(j.start,lastDay(j)),2)
  assert.equal(phase(j,'2026-12-31'),'Черновики')
  j.draft = false
  assert.equal(phase(j,'2026-12-30'),'Запланированные')
  assert.equal(phase(j,'2027-01-01'),'Текущие')
  assert.equal(phase(j,'2027-01-02'),'Завершённые')
  assert.ok(packing(j,catalog).some(t => t.includes('перчатки')))
  assert.ok(packing(j,catalog).includes('Сменная одежда'))
})

test('scheduled arrival, same-place activities, transfers between days and per-person estimates', () => {
  const j = blank('2027-01-04')
  Object.assign(j, { people: 2, budget: 1000 })
  j.days[0].origin = origin
  j.days[0].stops = [{ ...atPlace(place), minutes: 45 }, atEvent(event), { title: 'Обед', minutes: 60, at: '11:00' }]
  j.days.push({ time: '08:00', stops: [origin] })
  Object.assign(j.costs, { litre: 60, meals: 500, room: 1500, other: 100 })
  const paths = routesFor(j,catalog)
  assert.equal(paths[0].visits.length,2)
  assert.equal(paths[1].origin.name,'Музей')
  const leg = { distance: 100000, duration: 3600 }
  const roads = Object.fromEntries(paths.map(p => [p.key,{ result: { route: { ...leg, legs: [leg] } } }]))
  const summary = calculate(j,paths,roads)
  const [museum,show,lunch] = summary.days[0].rows
  assert.equal(museum.start,600)
  assert.equal(museum.issues.length,3)
  assert.equal(show.arrival,645)
  assert.match(show.issues.join(' '), /Опоздание на 45/)
  assert.match(lunch.issues.join(' '), /Пересечение/)
  assert.deepEqual(summary.amounts,{ fuel:960,tickets:600,lodging:1500,meals:2000,other:100 })
  assert.equal(summary.total,5160)
  assert.match(summary.warnings.join(' '), /Превышение.*билеты/)
  Object.assign(j.costs,{tickets:0,fuel:0})
  assert.equal(calculate(j,paths,roads).total,3600)
  assert.equal(fare('от 350 ₽'),null)
  assert.equal(fare('Бесплатно'),0)
})

test('a missing venue never produces invented coordinates, cancelled and inaccessible events are flagged', () => {
  const j = blank('2027-01-05')
  j.days[0].stops = [atEvent(event),{ title:'Нет в афише',event_id:20,minutes:30 }]
  const paths = routesFor(j,{ ...catalog, events:[{...event,attraction:null,status:'cancelled'}] })
  assert.equal(paths[0].key,'')
  const rows = calculate(j,paths,{}).days[0].rows
  assert.match(rows[0].issues.join(' '),/отменено.*события нет.*Нет координат/)
  assert.equal(rows[0].placeId,undefined)
  assert.match(calendar(j,calculate(j,paths,{}),'test'), /STATUS:CANCELLED/)
  assert.match(rows[1].issues.join(' '),/недоступен/)
})

test('export uses Ufa wall clock and escapes calendar text without sharing departure, budget or packing', () => {
  const j = blank('2027-01-04')
  j.name = 'Встреча; друзья\nBEGIN:VEVENT'
  j.checklist = [{ title:'Секрет', done:false }]
  j.days[0].origin = origin
  j.days[0].stops = [{ title:'Утро'.repeat(35), at:'01:00', minutes:60 }]
  const s = calculate(j,routesFor(j,catalog),{})
  const text = calendar(j,s,'test')
  assert.ok(text.includes('DTSTART:20270103T200000Z'))
  assert.equal(text.split('\r\nBEGIN:VEVENT').length,2)
  assert.ok(text.split('\r\n').every(line => Buffer.byteLength(line)<=75))
  assert.doesNotMatch(sharedPlan(j,s),/Дом|Секрет|54\.1/)
})

test('personal and catalogue routes keep stop order, pins and durations', () => {
  const stops = importRoute({ stops:[{attraction_id:10,visit_minutes:30},{...origin.point,name:'Вид'}] },catalog.places)
  assert.equal(stops[0].minutes,30)
  assert.deepEqual(stops[1].point,origin.point)
  assert.throws(() => importRoute({stops:[{attraction_id:9}]},catalog.places))
})
