import type { Mode, Point } from './trips'
import type { Summary } from './journeys'

export const categories = { fuel: 'Топливо', meals: 'Питание', lodging: 'Ночлег', tickets: 'Билеты', other: 'Прочее' }
export type Category = keyof typeof categories
export type Expense = { id: string; cost: number; note: string; payer: number; category: Category; date_paid: string }
export type RoadStop = {
  id: string; day: number; name: string; status: 'visited' | 'planned' | 'skipped'
  visited: string | null; diary: boolean; point: Point | null; place: number | null; region: number | null; minutes: number
}
export type Progress = {
  name: string; started: string; finished: string | null; paused: boolean; day: number; days: number
  mode: Mode; plan_revision: number; stops: RoadStop[]; expenses: Expense[]; people: string[]; badges: string[]
  amounts: Summary['amounts']; budget: number
}
export type Change = (patch: Partial<Progress>) => void
export type Fix = Point & { time: number; accuracy: number }
export type Track = Fix[][]

export function ledger(p: Pick<Progress, 'people' | 'expenses' | 'amounts'>) {
  const spent = p.expenses.reduce((sum,e) => sum + e.cost, 0)
  const base = Math.floor(spent / p.people.length)
  const shares = p.people.map((name,i) => {
    const share = base + Number(i < spent % p.people.length)
    const paid = p.expenses.reduce((sum,e) => sum + (e.payer === i ? e.cost : 0), 0)
    return { name: name || 'Участник ' + (i+1), paid, share, balance: paid - share }
  })
  const rows = (Object.keys(categories) as Category[]).map(k => ({
    label: categories[k], plan: p.amounts[k], actual: p.expenses.reduce((sum,e) => sum + (e.category === k ? e.cost : 0), 0) / 100,
  }))
  return { shares, rows, total: spent / 100, plan: rows.reduce((sum,e) => sum + e.plan, 0) }
}

export function markStop(p: Progress, id: string, status: RoadStop['status'], date: string, diary = false) {
  return p.stops.map(s => s.id === id ? { ...s, status, visited: status === 'visited' ? date : null,
    diary: status === 'visited' && !!s.place && diary } : s)
}
export function moveStop(stops: RoadStop[], from: string, to: string) {
  const result = [...stops]
  const a = stops.findIndex(s => s.id === from), b = stops.findIndex(s => s.id === to)
  if (a >= 0 && b >= 0 && stops[a].day === stops[b].day) result.splice(b,0,...result.splice(a,1))
  return result
}

const rad = Math.PI / 180
export function metres(a: Point, b: Point) {
  return 6371000 * rad * Math.hypot(b.latitude - a.latitude,
    (b.longitude - a.longitude) * Math.cos((b.latitude + a.latitude) / 2 * rad))
}
export function addFix(track: Track, fix: Fix, start: boolean): Track {
  if (fix.accuracy > 80) return track
  const part = track.at(-1), prev = part?.at(-1)
  if (start || !part || !prev || fix.time - prev.time > 180000) return [...track, [fix]]
  const d = metres(prev, fix)
  if (fix.time <= prev.time || d < Math.max(12, prev.accuracy, fix.accuracy)) return track
  if (d / ((fix.time - prev.time) / 1000) > 70) return [...track, [fix]]
  return [...track.slice(0,-1), [...part,fix]]
}
export function trackLength(track: Track) {
  return track.reduce((sum,part) => sum + part.reduce((n,v,i) => i ? n + metres(part[i-1],v) : n, 0), 0)
}
export function arrived(fix: Fix, point: Point) {
  return fix.accuracy <= 60 && metres(fix, point) <= 100
}
export function finish(p: Progress, day: string): Partial<Progress> {
  return { finished: day, paused: false, stops: p.stops.map(s => s.status === 'planned' ? { ...s, status: 'skipped' } : s) }
}
export function summary(p: Progress) {
  const done = p.stops.filter(s => s.status === 'visited')
  const regions = new Set(done.map(s => s.region).filter(Boolean)).size
  return { done, regions, places: new Set(done.map(s => s.place).filter(Boolean)).size,
    skipped: p.stops.filter(s => s.status === 'skipped').length, days: new Set(done.map(s => s.day)).size }
}
