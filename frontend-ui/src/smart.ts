import type { Point } from './trips'

export const smartApi = (import.meta.env.VITE_AI_API_URL ?? '/ai-api').replace(/\/$/, '')
export type Start = { origin: Point; name: string; geolocation?: boolean }

export function departure(start: Start) {
  return { ...start.origin, name: start.name, visit_minutes: 0,
    source: start.geolocation ? 'geolocation' as const : null }
}
