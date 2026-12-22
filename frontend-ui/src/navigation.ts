import type { Mode, Plan, Point, Stop } from './trips'

export const applications = {
  '2gis': '2ГИС',
  yandex: 'Яндекс Карты',
  navigator: 'Яндекс Навигатор',
}
export type NavigatorId = keyof typeof applications
export type Destination = { id: NavigatorId; label: string; url: string }

function valid(point: Point) {
  return Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180
}

function latLon(point: Point) {
  return point.latitude + ',' + point.longitude
}

function naviLink(points: Point[]) {
  const params = new URLSearchParams()
  function pin(key: string, p: Point) {
    params.set('lat_' + key, String(p.latitude))
    params.set('lon_' + key, String(p.longitude))
  }
  if (points.length > 1) pin('from', points[0])
  pin('to', points[points.length - 1])
  points.slice(1, -1).forEach((p, i) => pin('via_' + i, p))
  return 'yandexnavi://build_route_on_map?' + params
}

// One point means "from my position". Let the destination app obtain the origin.
export function destinations(points: Point[], mode: Mode, preferred?: NavigatorId | null) {
  if (!points.length || points.length > 15 || !points.every(valid)) return []
  const fromHere = points.length === 1
  const walking = mode === 'pedestrian'
  const links: Destination[] = []
  const segmentSize = 10 // 2GIS accepts eight intermediate stops.
  for (let first = 0; first === 0 || first < points.length - 1; first += segmentSize - 1) {
    const segment = points.slice(first, first + segmentSize)
    const pairs = segment.map(p => p.longitude + ',' + p.latitude)
    if (fromHere) pairs.unshift('')
    const range = points.length > segmentSize ? ' · ' + (first + 1) + '–' + (first + segment.length) : ''
    links.push({
      id: '2gis', label: applications['2gis'] + range,
      url: 'https://2gis.ru/directions/' + (walking ? 'tab/pedestrian/' : '') + 'points/' + pairs.join('%7C'),
    })
  }
  const route = (fromHere ? '~' : '') + points.map(latLon).join('~')
  links.push({
    id: 'yandex', label: applications.yandex,
    url: 'https://yandex.ru/maps/?mode=routes&rtext=' + route + '&rtt=' + (walking ? 'pd' : 'auto'),
  })
  if (!walking) links.push({ id: 'navigator', label: applications.navigator, url: naviLink(points) })
  return links.sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred))
}

// A shared copy carries no account ID, private plan ID, custom labels or notes.
export function sharedTrip(origin: string, mode: Mode, stops: Stop[]) {
  const tokens = stops.map(stop => {
    const point = 'attraction_id' in stop ? String(stop.attraction_id) : latLon(stop)
    return stop.visit_minutes == null ? point : point + '@' + stop.visit_minutes
  })
  return origin + '/routes/new#v1:' + mode + ':' + tokens.join(';')
}

export function readSharedTrip(hash: string): Plan {
  const invalid = new Error('Ссылка на маршрут повреждена или устарела.')
  const match = /^#v1:(auto|pedestrian):([0-9.,;@-]+)$/.exec(hash)
  if (!match || hash.length > 1000) throw invalid
  const tokens = match[2].split(';')
  if (tokens.length < 2 || tokens.length > 15) throw invalid
  const stops: Stop[] = tokens.map((entry, i) => {
    const [token, minutes, extra] = entry.split('@')
    if (extra !== undefined || (minutes !== undefined && (!/^\d{1,4}$/.test(minutes) || Number(minutes) > 1440))) throw invalid
    const timing = minutes === undefined ? {} : { visit_minutes: Number(minutes) }
    if (/^[1-9]\d*$/.test(token) && Number.isSafeInteger(Number(token))) return { attraction_id: Number(token), ...timing }
    if (!/^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(token)) throw invalid
    const [latitude, longitude] = token.split(',').map(Number)
    if (latitude < 51.5 || latitude > 56.6 || longitude < 53 || longitude > 60.01) throw invalid
    return { latitude, longitude, name: 'Точка ' + (i + 1), ...timing }
  })
  return { name: 'Маршрут по ссылке', travel_mode: match[1] as Mode, stops }
}
