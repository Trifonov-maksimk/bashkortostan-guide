import { createContext, useContext } from 'react'
import { TOURISM_API } from './tourismApi'

export type Target = 'places' | 'routes' | 'trips'
export type Mark = 'favorite' | 'wanted' | 'completed'
export type PlaceRef = { id: number; name: string }
export type Visit = {
  id: number
  attraction_id: number
  name: string
  slug: string | null
  visited_on: string
  rating: number | null
  notes: string
  photos: string[]
}
export type Passport = {
  places: number; regions: number[]; cities: number; districts: number
  total_cities: number; total_districts: number; published_photos: number; shikhans: number
}
export type Travel = {
  favorites: number[]
  visited: number[]
  wanted: number[]
  routes: { kind: 'routes' | 'trips'; id: number; name: string; favorite: boolean; completed: boolean }[]
  passport?: Passport
}
type Actions = {
  data?: Travel
  busy: boolean
  error: string
  refresh: () => void
  mark: (kind: Target, id: number, field: Mark, value: boolean) => void
  record: (place?: PlaceRef, visit?: Visit) => void
  remove: (visit: Visit) => void
}

export const TravelContext = createContext<Actions | null>(null)
export function useTravel() {
  const value = useContext(TravelContext)
  if (!value) throw new Error('TravelProvider missing')
  return value
}
export class TravelLoginRequired extends Error {}

export async function travelRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(TOURISM_API + '/traveler' + path, {
    ...options, credentials: 'include', cache: 'no-store',
  })
  if (!res.ok) {
    if (res.status === 401) throw new TravelLoginRequired('Войдите в аккаунт, чтобы сохранить свои открытия.')
    const problem = await res.json().catch(() => null)
    throw new Error(typeof problem?.detail === 'string' ? problem.detail : 'Не удалось загрузить данные путешествий.')
  }
  return res.status === 204 ? undefined as T : res.json()
}

export const placeUrl = (slug: string) => '/places/' + encodeURIComponent(slug)
export const tripUrl = (kind: Target, id: number) => (kind === 'trips' ? '/routes/mine/' : '/routes/') + id
export const visitDate = (value: string) => new Date(value + 'T12:00:00').toLocaleDateString('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric',
})
export const today = () => new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Yekaterinburg',
}).format(new Date())
