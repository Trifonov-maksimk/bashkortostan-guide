import type { Attraction } from './tourismApi'
import type { Directions, Mode, Point, Stop, Visit } from './trips'

export function destination(place: Attraction | undefined, mode: Mode): Pick<Visit, 'point' | 'access'> {
  if (mode === 'auto' && place?.parking_latitude != null && place.parking_longitude != null) {
    return { point: { latitude: place.parking_latitude, longitude: place.parking_longitude }, access: 'Парковка' }
  }
  if (mode === 'pedestrian' && place?.trailhead_latitude != null && place.trailhead_longitude != null) {
    return { point: { latitude: place.trailhead_latitude, longitude: place.trailhead_longitude }, access: 'Начало тропы' }
  }
  return { point: place?.latitude != null && place.longitude != null
    ? { latitude: place.latitude, longitude: place.longitude } : null }
}

export function resolveStops(stops: Stop[], places: Attraction[], mode: Mode): Visit[] {
  return stops.map(stop => {
    if (!('attraction_id' in stop)) {
      return { name: stop.name, point: { latitude: stop.latitude, longitude: stop.longitude }, minutes: stop.visit_minutes }
    }
    const place = places.find(p => p.id === stop.attraction_id)
    return { name: place?.name ?? 'Место недоступно', place, ...destination(place, mode),
      minutes: stop.visit_minutes ?? place?.duration_minutes }
  })
}

export function tripTime(visits: Visit[], travelSeconds: number) {
  const visiting = visits.reduce((sum, visit) => sum + (visit.minutes ?? 0) * 60, 0)
  return { visiting, total: travelSeconds + visiting, missing: visits.filter(v => v.minutes == null).length }
}

export function inRegion(p: Point) {
  return p.latitude >= 51.5 && p.latitude <= 56.6 && p.longitude >= 53 && p.longitude <= 60.01
}

function xml(text: string) {
  return text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function gpx(name: string, visits: Visit[], result: Directions) {
  const title = xml(name.trim() || 'Поездка по Башкортостану')
  const points = visits.map(({ point, name, access, minutes }, i) => {
    if (!point) throw new Error('Для экспорта нужны координаты всех остановок.')
    const label = [name.trim() || 'Точка', access].filter(Boolean).join(' · ')
    const desc = minutes == null ? '' : '<desc>Остановка на ' + minutes + ' мин</desc>'
    return '<wpt lat="' + point.latitude + '" lon="' + point.longitude + '"><name>' + (i + 1) + '. ' +
      xml(label) + '</name>' + desc + '</wpt>'
  })
  const track = result.route.geometry.coordinates.map(([lon, lat]) => '<trkpt lat="' + lat + '" lon="' + lon + '"/>')
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="БашГид">',
    '<metadata><name>' + title + '</name><desc>© OpenStreetMap contributors · https://www.openstreetmap.org/copyright</desc></metadata>',
    ...points, '<trk><name>' + title + '</name><trkseg>', ...track, '</trkseg></trk></gpx>'].join('\n')
}
