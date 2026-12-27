import type { Directions, Point } from './trips'
import type { Activity } from './journeys'
import type { Region } from './tourismApi'

export const kinds = { hotel: 'Гостиница', cafe: 'Кафе', camp: 'Кемпинг', parking: 'Парковка', fuel: 'АЗС' }
export type Kind = keyof typeof kinds
export type Facility = Point & {
  id: number; kind: Kind; region_id: number; name: string | null; address: string | null
  hours: string | null; paid: boolean | null; source: string; observed: string; active: boolean
}
export type Hit = { item: Facility; metres?: number; before?: number }
export const label = (item: Facility) => item.name || kinds[item.kind]
export const position = (item: Point) => item.latitude.toFixed(5) + ', ' + item.longitude.toFixed(5)
export function activity(item: Facility): Activity {
  const kind = kinds[item.kind]
  return { title: item.name && item.name !== kind ? kind + ' · ' + item.name : kind + ' · ' + position(item),
    minutes: { cafe: 45, hotel: 30, camp: 30, fuel: 10, parking: 10 }[item.kind],
    point: { latitude: item.latitude, longitude: item.longitude } }
}

export function filterFacilities(rows: Hit[], regions: Region[], kind: string, region: number, search: string) {
  const names = new Map(regions.map(r => [r.id, r]))
  const query = search.toLowerCase().trim()
  return rows.filter(({ item }) => {
    const area = names.get(item.region_id)
    return (!kind || item.kind === kind) && (!region || item.region_id === region || area?.parent_id === region) &&
      (!query || [kinds[item.kind], item.name, item.address, area?.name, position(item)].join(' ').toLowerCase().includes(query))
  })
}

type Coord = [number, number] // longitude, latitude
const scale = 6371000 * Math.PI / 180

// Distance to the nearest point of each segment in a local tangent plane.
// Group bounds cheaply reject remote road sections before testing their segments.
export function indexLine(line: Coord[]) {
  const blocks: { i: number; minX: number; maxX: number; minY: number; maxY: number }[] = []
  for (let i = 0; i < line.length; i += 48) {
    const part = line.slice(i, i + 49)
    const x = part.map(p => p[0]), y = part.map(p => p[1])
    blocks.push({ i, minX: Math.min(...x), maxX: Math.max(...x), minY: Math.min(...y), maxY: Math.max(...y) })
  }
  return (lon: number, lat: number, radius: number, after = 0) => {
    const sx = scale * Math.cos(lat * Math.PI / 180)
    let best = radius, progress = -1
    for (const block of blocks) {
      if (block.i + 48 < after || block.minY > lat + best / scale || block.maxY < lat - best / scale ||
          block.minX > lon + best / sx || block.maxX < lon - best / sx) continue
      for (let i = Math.max(block.i, Math.floor(after)); i < Math.min(line.length, block.i + 48); i++) {
        const a = line[i], b = line[i+1] || a
        const x = (a[0] - lon) * sx, y = (a[1] - lat) * scale
        const dx = (b[0] - a[0]) * sx, dy = (b[1] - a[1]) * scale
        const length2 = dx * dx + dy * dy
        const t = Math.max(0, after - i, Math.min(1, length2 ? -(x * dx + y * dy) / length2 : 0))
        const dist = Math.hypot(x + dx * t, y + dy * t)
        if (dist < best || (dist === best && progress < 0)) {
          best = dist
          progress = i + t
        }
      }
    }
    return { metres: best, progress }
  }
}

export function along(items: Facility[], radius: number, route?: Directions, origin?: Point): Hit[] {
  const line: Coord[] = route?.route.geometry.coordinates ?? (origin ? [[origin.longitude, origin.latitude]] : [])
  if (!line.length) return items.map(item => ({ item }))
  const closest = indexLine(line)
  const stops: number[] = []
  const waypoints = route?.waypoints ?? []
  for (const [index,p] of waypoints.entries()) {
    // A round trip ends at the final occurrence of the starting coordinate.
    stops.push(index === waypoints.length - 1 ? line.length - 1 :
      closest(p.location[0], p.location[1], Infinity, stops.at(-1) ?? 0).progress)
  }
  return items.flatMap(item => {
    const { metres, progress } = closest(item.longitude, item.latitude, radius)
    if (progress < 0) return []
    const next = stops.findIndex((p,i) => i > 0 && p >= progress)
    return [{ item, metres, before: next < 0 ? undefined : next }]
  }).sort((a,b) => a.metres - b.metres)
}
