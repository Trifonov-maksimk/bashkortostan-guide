import type { Attraction, Region, TouristRoute } from './tourismApi'

export const categories = {
  festival: 'Фестиваль', concert: 'Концерт', theatre: 'Спектакль',
  exhibition: 'Выставка', sport: 'Спорт', other: 'Другое',
}
export const statuses = { draft: 'Черновик', published: 'Опубликовано', cancelled: 'Отменено' }
export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

export type EventData = {
  name: string
  category: keyof typeof categories
  description: string
  venue: string
  region_id: number
  attraction_id: number | null
  start_date: string
  end_date: string
  start_time: string | null
  closed_days: number[]
  price: string | null
  source: string
  checked: string
  status: keyof typeof statuses
}

export type Listing = EventData & { id: number, region: Region, attraction: Attraction | null }

export function hasOpenDay({ start_date, end_date, closed_days }: EventData) {
  const day = new Date(start_date + 'T00:00:00Z')
  const end = new Date(end_date + 'T00:00:00Z')
  for (let count = 0; count < 7 && day <= end; count++) {
    if (!closed_days.includes((day.getUTCDay() + 6) % 7)) return true
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return false
}

export function dateLabel(day: string, year = true) {
  return new Date(day + 'T12:00:00').toLocaleDateString('ru-RU',
    { day: 'numeric', month: 'long', year: year ? 'numeric' : undefined })
}

export function schedule(item: EventData) {
  const { start_date: start, end_date: end, start_time: time } = item
  const period = start === end ? dateLabel(start) :
    dateLabel(start, start.slice(0, 4) !== end.slice(0, 4)) + ' — ' + dateLabel(end)
  return period + (time ? ' · ' + time.slice(0, 5) : '')
}

export function relatedRoutes(routes: TouristRoute[], item: Listing) {
  const exact = routes.filter(route => route.stops.some(stop => stop.attraction.id === item.attraction_id))
  if (exact.length) return { exact: true, routes: exact }
  return { exact: false, routes: routes.filter(route => route.stops.some(stop => stop.attraction.region_id === item.region_id)) }
}
