import { useEffect, useRef, useState } from 'react'
import { fetchAllPlaces, fetchRoutes, TOURISM_API, USER_API, type TouristRoute } from './tourismApi'
import { fromCatalog, tripRequest, type Directions, type SavedTrip, type Point } from './trips'
import { atEvent, atPlace, blank, calculate, dayAt, emptyDay, importRoute, lastDay, routesFor, span,
  type Catalog, type Journey, type Roads, type SavedJourney } from './journeys'
import { today } from './traveler'
import type { Listing } from './eventUtils'
import { activity, type Facility } from './facilities'

export class LoginNeeded extends Error {}
export async function request<T>(path = '', method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(TOURISM_API + '/journeys' + path, {
    method, credentials: 'include', cache: 'no-store', signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined, body: JSON.stringify(body),
  })
  if (res.status === 401) throw new LoginNeeded('Войдите, чтобы работать с путешествиями.')
  if (!res.ok) {
    const error = await res.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail :
      res.status === 422 ? 'Проверьте название, даты и суммы в плане.' : 'Не удалось выполнить запрос. Повторите позже.')
  }
  return res.status === 204 ? undefined as T : res.json()
}

export type EditorData = Catalog & {
  routes: TouristRoute[]; personal: SavedTrip[]; plan: Journey; saved?: SavedJourney
  changed: boolean; focus: number; notice: string; guest: boolean
}

export function firstShowing(event: Listing, start: string) {
  let date = start < event.start_date ? event.start_date : start
  while (date <= event.end_date && event.closed_days.includes((new Date(date).getUTCDay() + 6) % 7)) date = dayAt(date, 1)
  return date <= event.end_date ? date : undefined
}

export async function editor(id: string, params: URLSearchParams, signal: AbortSignal): Promise<EditorData> {
  const saved = id === 'new' ? undefined : await request<SavedJourney>('/' + id, 'GET', undefined, signal)
  const plan = saved ? structuredClone(saved.plan) : blank(today())
  const viewer = saved?.role === 'viewer'
  if (viewer) params = new URLSearchParams()
  let guest = false
  if (!saved) {
    const profile = await fetch(USER_API + '/users/me', { credentials: 'include', signal })
    guest = profile.status === 401
    if (!guest && !profile.ok) throw new Error('Не удалось проверить вход. Обновите страницу.')
  }
  const [places, events, routes, personal] = await Promise.all([
    fetchAllPlaces(signal), tripRequest<Listing[]>('/events', { signal }), viewer ? [] : fetchRoutes(signal),
    guest || viewer ? [] : tripRequest<SavedTrip[]>('/my-routes', { signal }),
  ])
  const ids = new Set(plan.days.flatMap(day => day.stops.map(s => s.event_id)))
  await Promise.all([...ids].filter(key => key && !events.some(e => e.id === key)).map(async key => {
    const response = await fetch(TOURISM_API + '/events/' + key, { signal })
    if (response.ok) events.push(await response.json())
    else if (response.status !== 404) throw new Error('Не удалось сверить афишу.')
  }))
  let changed = false, focus = 0, notice = ''
  const event = events.find(e => e.id === Number(params.get('event')) && e.status === 'published')
  const place = places.find(p => p.id === Number(params.get('place')))
  if (params.has('facility')) {
    const item = await tripRequest<Facility>('/facilities/' + Number(params.get('facility')), { signal })
    const stop = activity(item)
    focus = plan.days.findIndex(day => day.stops.length < 15)
    if (focus < 0) throw new Error('Все дни заполнены. Освободите одну остановку в программе.')
    if (plan.days[focus].stops.some(s => s.point?.latitude === item.latitude && s.point.longitude === item.longitude)) {
      notice = 'Этот объект уже есть в программе дня.'
    } else {
      plan.days[focus].stops.push(stop)
      if (!saved) plan.name = stop.title
      changed = true
      notice = 'Добавлено в день ' + (focus + 1) + '. Проверьте время остановки и сохраните план.'
    }
  } else if (!saved && (params.has('route') || params.has('personal'))) {
    const route = routes.find(r => r.id === Number(params.get('route')))
    const original = route ? fromCatalog(route) : personal.find(r => r.id === Number(params.get('personal')))
    if (!original) throw new Error('Маршрут недоступен. Проверьте вход в аккаунт и ссылку.')
    plan.name = original.name
    plan.mode = original.travel_mode
    plan.days[0].stops = importRoute(original, places)
    changed = true
    notice = 'Добавьте дни, чтобы распределить остановки маршрута.'
  } else if (event || place) {
    const date = event ? firstShowing(event, saved ? plan.start : today()) : plan.start
    if (!date || (saved && date > lastDay(plan))) notice = 'Событие вне дат путешествия. Измените период и добавьте его из афиши дня.'
    else {
      if (!saved) plan.start = date
      focus = span(plan.start, date) - 1
      const stops = plan.days[focus].stops
      if (event && stops.some(s => s.event_id === event.id)) notice = 'Событие уже в программе.'
      else if (stops.length >= 15) notice = 'В этом дне уже 15 остановок.'
      else {
        stops.push(event ? atEvent(event) : atPlace(place!))
        changed = true
        notice = 'Добавлено в программу. Проверьте длительность и сохраните изменения.'
        if (!saved) plan.name = (event?.name ?? place!.name).slice(0, 240)
      }
    }
  } else if (params.has('event') || params.has('place')) notice = 'Место или событие недоступно.'
  return { saved, plan, changed, focus, notice, guest, places, events, routes, personal }
}

export function resize(plan: Journey, end: string) {
  const length = span(plan.start, end)
  if (!Number.isInteger(length) || length < 1 || length > 31) return
  if (plan.days.slice(length).some(day => day.stops.length || day.origin) &&
    !confirm('В удаляемых днях есть остановки. Сократить путешествие и удалить их?')) return
  return Array.from({ length }, (_, i) => plan.days[i] ?? emptyDay())
}

export async function route(key: string, signal: AbortSignal) {
  const send = (body: string) => tripRequest<Directions>('/directions', { method: 'POST', body, signal })
  const data = JSON.parse(key) as { travel_mode: string; points: Point[] }
  if (data.points.length <= 15) return send(key)
  // An additional departure point can precede the 15 stops in a day.
  const a = await send(JSON.stringify({ ...data, points: data.points.slice(0, 15) }))
  const b = await send(JSON.stringify({ ...data, points: data.points.slice(14) }))
  const tail = a.route.geometry.coordinates.at(-1)!
  const head = b.route.geometry.coordinates[0]
  if (Math.abs(tail[0] - head[0]) + Math.abs(tail[1] - head[1]) > .0001) throw new Error('Дорога прерывается. Сократите число остановок.')
  a.route.distance += b.route.distance
  a.route.duration += b.route.duration
  a.route.legs.push(...b.route.legs)
  a.route.geometry.coordinates = a.route.geometry.coordinates.concat(b.route.geometry.coordinates.slice(1))
  a.waypoints.push(...b.waypoints.slice(1))
  return a
}

export function useSummary(plan: Journey, catalog: Catalog) {
  const paths = routesFor(plan, catalog)
  const keys = JSON.stringify([...new Set(paths.map(p => p.key).filter(Boolean))])
  const [roads, setRoads] = useState<Roads>({})
  const ready = useRef(new Set<string>())
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    const active = new Set<string>(JSON.parse(keys))
    const queue = [...active].filter(key => !ready.current.has(key))
    const store = (key: string, road: Roads[string]) => {
      if (ctrl.signal.aborted) return
      ready.current.add(key)
      setRoads(old => ({ ...old, [key]: road }))
    }
    const run = async () => {
      while (queue.length && !ctrl.signal.aborted) {
        const key = queue.shift()!
        try {
          const result = await route(key, ctrl.signal)
          store(key, { result })
        } catch (error) {
          store(key, { error: (error as Error).message })
        }
      }
    }
    const timer = setTimeout(() => {
      for (const k of ready.current) if (!active.has(k)) ready.current.delete(k)
      setRoads(old => Object.fromEntries(Object.entries(old).filter(([k]) => active.has(k))))
      void run()
      void run()
    }, 300)
    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [keys, retry])
  return { summary: calculate(plan, paths, roads), retry: () => { ready.current.clear(); setRoads({}); setRetry(retry + 1) } }
}
