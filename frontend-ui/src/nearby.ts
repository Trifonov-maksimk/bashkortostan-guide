import type { Point } from './trips'
import type { Attraction } from './tourismApi'

export function nearby(places: Attraction[], origin: Point, radius: number) {
  const rad = Math.PI / 180
  return places.flatMap(place => {
    if (place.latitude == null || place.longitude == null || place.is_active === false ||
      /^(тест|test)/i.test(place.name)) return []
    const dLat = (place.latitude - origin.latitude) * rad
    const dLon = (place.longitude - origin.longitude) * rad
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(place.latitude * rad) *
      Math.cos(origin.latitude * rad) * Math.sin(dLon / 2) ** 2
    const metres = 12742000 * Math.asin(Math.min(1, Math.sqrt(a)))
    return metres <= radius * 1000 ? [{ place, metres }] : []
  }).sort((a, b) => a.metres - b.metres)
}
