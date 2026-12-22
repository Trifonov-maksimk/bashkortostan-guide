import type { Attraction } from './tourismApi'
import type { Listing } from './eventUtils'
import type { Directions, Mode, Plan, Point, Visit } from './trips'
import { destination } from './planning.ts'

export type Activity = {
  title: string; minutes: number; at?: string | null; ticket?: number | null
  place_id?: number | null; event_id?: number | null; point?: Point | null
}
export type Day = { time: string; origin?: Activity | null; stops: Activity[] }
export type Costs = { consumption: number; litre: number; room: number; meals: number; other: number; fuel?: number | null; tickets?: number | null }
export type Journey = {
  name: string; start: string; people: number; mode: Mode; draft: boolean; budget: number
  days: Day[]; costs: Costs; checklist: { title: string; done: boolean }[]
}
export type SavedJourney = { id: number; revision: number; plan: Journey; role: 'owner' | 'viewer' | 'editor' }
export type Catalog = { places: Attraction[]; events: Listing[] }
export type Road = { result?: Directions; error?: string }
export type Roads = Record<string, Road>
export const emptyDay = (): Day => ({ time: '09:00', stops: [] })
export const blank = (start: string): Journey => ({
  name: '', start, people: 1, mode: 'auto', draft: true, budget: 0,
  days: [emptyDay()], costs: { consumption: 8, litre: 0, room: 0, meals: 0, other: 0 }, checklist: [],
})

export function dayAt(start: string, index: number) {
  const date = new Date(start + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + index)
  return date.toISOString().slice(0, 10)
}
export function span(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86400000 + 1
}
export const lastDay = (plan: Journey) => dayAt(plan.start, plan.days.length - 1)
export function phase(plan: Journey, today: string) {
  return plan.draft ? 'Черновики' : plan.start > today ? 'Запланированные' : lastDay(plan) < today ? 'Завершённые' : 'Текущие'
}
export function clock(minutes: number) {
  const day = Math.floor(minutes / 1440)
  return [Math.floor(minutes / 60) % 24, minutes % 60].map(n => String(n).padStart(2, '0')).join(':') + (day ? ' +' + day : '')
}
const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
export const rub = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽'
export function fare(raw?: string | null) {
  const value = raw?.trim().toLowerCase() ?? ''
  if (['бесплатно', 'вход свободный', 'вход бесплатный'].includes(value)) return 0
  const m = value.match(/^(\d{1,7})\s*(?:₽|руб\.?|рублей)(?:\s*\(взрослый\))?$/)
  return m ? Number(m[1]) : null
}
export const atPlace = (p: Attraction): Activity => ({ place_id: p.id, title: p.name, minutes: p.duration_minutes ?? 60 })
export const atEvent = (e: Listing): Activity => ({ event_id: e.id, title: e.name, minutes: 90 })
export function importRoute(route: Plan, places: Attraction[]): Activity[] {
  return route.stops.map(s => {
    if ('attraction_id' in s) {
      const place = places.find(p => p.id === s.attraction_id)
      if (!place) throw new Error('В маршруте есть недоступное место.')
      return { ...atPlace(place), minutes: s.visit_minutes ?? place.duration_minutes ?? 60 }
    }
    return { title: s.name, point: { latitude: s.latitude, longitude: s.longitude }, minutes: s.visit_minutes ?? 0 }
  })
}

function locate(stop: Activity, catalog: Catalog, mode: Mode) {
  const event = stop.event_id ? catalog.events.find(e => e.id === stop.event_id) : undefined
  const place = event?.attraction ?? (stop.place_id ? catalog.places.find(p => p.id === stop.place_id) : undefined)
  const visit: Visit = { name: event?.name || place?.name || stop.title, minutes: stop.minutes,
    ...(stop.point ? { point: stop.point } : destination(place, mode)) }
  return { stop, event, place, visit }
}

export function routesFor(plan: Journey, catalog: Catalog) {
  let carry: Visit | undefined
  return plan.days.map((day, index) => {
    const date = dayAt(plan.start, index)
    const origin = day.origin ? locate(day.origin, catalog, plan.mode).visit : carry
    const visits: Visit[] = []
    if (origin?.point) visits.push({ ...origin, minutes: 0 })
    const stops = day.stops.map(activity => {
      const item = locate(activity, catalog, plan.mode)
      const point = item.visit.point
      const before = visits.at(-1)?.point
      const moves = !!point && !!before && (point.latitude !== before.latitude || point.longitude !== before.longitude)
      if (point && (!before || moves)) visits.push(item.visit)
      return { ...item, leg: moves ? visits.length - 2 : -1 }
    })
    carry = visits.at(-1)
    const key = visits.length > 1 ? JSON.stringify({ travel_mode: plan.mode, points: visits.map(v => v.point) }) : ''
    return { date, origin, visits, stops, key, time: day.time }
  })
}

export function calculate(plan: Journey, paths: ReturnType<typeof routesFor>, roads: Roads) {
  let metres = 0, tickets = 0, unknown = 0, previousEnd = 0
  const days = paths.map(({ stops, key, date, visits, origin, time }, index) => {
    const result = roads[key]?.result
    const pending = !!key && !roads[key]
    const warnings: string[] = []
    const weekday = (new Date(date).getUTCDay() + 6) % 7
    const month = Number(date.slice(5, 7))
    let cursor = mins(time)
    if (previousEnd > cursor) warnings.push('Предыдущий день заканчивается позже этого старта.')
    if (origin && !origin.point) warnings.push('Нет координат старта. Дорога до первой точки не учтена.')
    if (roads[key]?.error) warnings.push('Дорога не учтена. ' + roads[key].error)
    metres += result?.route.distance ?? 0
    const booked: { title: string; start: number; end: number }[] = []
    const rows = stops.map(({ stop, place, visit, event, leg }) => {
      const issues: string[] = []
      const road = leg >= 0 ? result?.route.legs[leg] : undefined
      const arrival = cursor + Math.ceil((road?.duration ?? 0) / 60)
      const fixed = event?.start_time?.slice(0, 5) || stop.at
      const start = fixed ? mins(fixed) : arrival
      const end = start + stop.minutes
      if (fixed) {
        if (arrival > start) issues.push('Опоздание на ' + (arrival - start) + ' мин при таком порядке остановок.')
        for (const slot of booked) {
          if (slot.start < end && slot.end > start) issues.push('Пересечение с «' + slot.title + '».')
        }
        booked.push({ title: visit.name, start, end })
      }
      cursor = Math.max(arrival, start) + stop.minutes
      if (cursor > 1440) issues.push('За пределами этого дня.')
      if (stop.event_id && !event) issues.push('Анонс недоступен. Проверьте расписание.')
      if (event) {
        if (event.status === 'cancelled') issues.push('Событие отменено.')
        if (date < event.start_date || date > event.end_date || event.closed_days.includes(weekday)) issues.push('В этот день события нет.')
      }
      if ((stop.place_id || stop.event_id) && !visit.point) issues.push('Нет координат. Путь через эту остановку не рассчитан.')
      if (place) {
        const info = place.visit_info
        if (info?.closed_days?.includes(weekday) || info?.closed_months?.includes(month)) issues.push('По календарю площадка закрыта.')
        if (!event && (!place.opening_hours || !info?.checked)) issues.push('Часы работы не подтверждены.')
        if (!event && place.duration_minutes && stop.minutes < place.duration_minutes) issues.push('На осмотр рекомендуют ' + place.duration_minutes + ' мин.')
      }
      const cancelled = event?.status === 'cancelled'
      const fee = cancelled ? 0 : stop.ticket ?? fare(event ? event.price : place?.ticket_price)
      if (fee == null && (stop.place_id || stop.event_id)) unknown++
      tickets += (fee ?? 0) * plan.people
      const venue = event?.venue || place?.address || visit.access || ''
      return { name: visit.name, start, end, arrival, venue, issues, road, fee, fixed, leg,
        cancelled, placeId: cancelled ? undefined : place?.id, eventTime: event?.start_time, hours: place?.opening_hours }
    })
    previousEnd = Math.max(0, cursor - 1440)
    return { index, date, origin, time, visits, rows, result, warnings, pending, finish: cursor }
  })
  const c = plan.costs
  const fuel = plan.mode === 'auto' ? metres / 100000 * c.consumption * c.litre : 0
  const amounts = { fuel: plan.mode === 'auto' ? c.fuel ?? fuel : 0, tickets: c.tickets ?? tickets,
    lodging: c.room * (days.length - 1), meals: c.meals * days.length * plan.people, other: c.other }
  const total = Object.values(amounts).reduce((a,b) => a + b, 0)
  const warnings: string[] = []
  if (plan.budget && total > plan.budget) warnings.push('Превышение бюджета на ' + rub(total - plan.budget) + '.')
  if (unknown && c.tickets == null) warnings.push('Не учтены билеты без подтверждённой цены (' + unknown + ').')
  if (plan.mode === 'auto' && c.fuel == null && !c.litre) warnings.push('Укажите цену литра для расчёта топлива.')
  if (paths.some(({ key, origin, stops }) => (key && roads[key]?.error) || (origin && !origin.point) ||
    stops.some(s => (s.stop.place_id || s.stop.event_id) && !s.visit.point))) {
    warnings.push('Часть пути может быть не учтена. Проверьте предупреждения по дням.')
  }
  return { days, metres, amounts, total, warnings, pending: days.some(d => d.pending) }
}
export type Summary = ReturnType<typeof calculate>

export function packing(plan: Journey, catalog: Catalog) {
  const tasks = new Set(['Документы', 'Аптечка', 'Вода и перекус', 'Зарядное устройство'])
  if (plan.mode === 'auto') tasks.add('Документы на автомобиль')
  if (plan.days.length > 1) tasks.add('Сменная одежда')
  for (const [i, day] of plan.days.entries()) {
    const month = Number(dayAt(plan.start, i).slice(5, 7))
    tasks.add(month >= 11 || month <= 3 ? 'Тёплая одежда и перчатки' : month >= 6 && month <= 8 ? 'Головной убор и крем от солнца' : 'Дождевик')
    for (const stop of day.stops) {
      const { place, event } = locate(stop, catalog, plan.mode)
      if (event) tasks.add('Билеты на мероприятия')
      if (plan.mode === 'pedestrian' || /гора|горы|природ|пещер|гора |туризм|поход|заповед|озер/i.test(place?.category.name ?? '')) {
        tasks.add('Треккинговая обувь и фонарь')
      }
      if (place?.visit_info?.equipment) tasks.add(place.visit_info.equipment.slice(0, 240))
    }
  }
  return [...tasks]
}
