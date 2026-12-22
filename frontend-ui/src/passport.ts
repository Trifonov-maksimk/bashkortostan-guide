import type { Travel } from './traveler'

export function achievements(data: Travel) {
  const p = data.passport
  if (!p) return []
  const badges = [
    { title: 'Первый шаг', goal: 'Посетить первое место', icon: 'step', count: data.visited.length, max: 1 },
    { title: 'Покоритель шиханов', goal: 'Посетить Торатау, Куштау и Юрактау', icon: 'peaks', count: p.shikhans, max: 3 },
    { title: 'Городской исследователь', goal: 'Побывать в 10 городах', icon: 'cities', count: p.cities, max: 10 },
    { title: 'Фотограф', goal: 'Опубликовать 10 фото в одобренных отзывах', icon: 'photos', count: p.published_photos, max: 10 },
    { title: 'Путешественник', goal: 'Посетить 50 разных мест', icon: 'traveler', count: data.visited.length, max: 50 },
    { title: 'Знаток Башкортостана', goal: 'Побывать во всех районах', icon: 'districts', count: p.districts, max: p.total_districts },
  ] as const
  return badges.map(b => ({ ...b, earned: b.max > 0 && b.count >= b.max }))
}

export function coverage(data: Travel) {
  return data.passport?.places ? Math.floor(1000 * data.visited.length / data.passport.places) / 10 : 0
}

export function matchesFilter(data: Travel, filter: string, id: number) {
  if (filter === 'unseen') return !data.visited.includes(id)
  if (filter === 'visited' || filter === 'wanted' || filter === 'favorites') return data[filter].includes(id)
  return true
}
