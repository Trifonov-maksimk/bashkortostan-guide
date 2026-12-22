import { TOURISM_API, type Attraction, type TouristRoute } from './tourismApi'

export type Mode = TouristRoute['travel_mode']
export type Point = { latitude: number; longitude: number }
export type Stop = ({ attraction_id: number; notes?: string | null } | (Point & {
  name: string; source?: 'geolocation' | null
})) & {
  visit_minutes?: number | null
}
export type Plan = { name: string; travel_mode: Mode; stops: Stop[] }
export type SavedTrip = Plan & { id: number }
export type Visit = { name: string; point: Point | null; place?: Attraction; access?: string; minutes?: number | null }
export type Leg = { distance: number; duration: number }
export type Directions = {
  route: Leg & { legs: Leg[]; geometry: { type: 'LineString'; coordinates: [number, number][] } }
  waypoints: { location: [number, number]; distance: number }[]
}

export function distance(metres: number) {
  if (metres < 1000) return Math.round(metres) + ' м'
  return (metres / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' км'
}

export function duration(seconds: number) {
  if (seconds === 0) return '0 мин'
  const minutes = Math.max(1, Math.round(seconds / 60))
  const hours = Math.floor(minutes / 60)
  return hours ? hours + ' ч' + (minutes % 60 ? ' ' + minutes % 60 + ' мин' : '') : minutes + ' мин'
}

export async function tripRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(TOURISM_API + path, {
    credentials: 'include', ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.detail === 'string' ? body.detail : response.status === 422
      ? 'Проверьте название, остановки и координаты.' : 'Сервис временно недоступен. Попробуйте ещё раз.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

export function fromCatalog(route: TouristRoute): Plan {
  return {
    name: route.name,
    travel_mode: route.travel_mode,
    stops: route.stops.map(s => ({ attraction_id: s.attraction.id, notes: s.notes, visit_minutes: s.visit_minutes })),
  }
}
