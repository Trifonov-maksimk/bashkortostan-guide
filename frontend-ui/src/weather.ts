import { useEffect, useState, useSyncExternalStore } from 'react'
import { TOURISM_API } from './tourismApi'
import { readPreview, resolveScene, weatherLabels, type Observation, type Preview } from './seasons'

function subscribe(update: () => void) {
  window.addEventListener('storage', update)
  window.addEventListener('weather-change', update)
  return () => {
    window.removeEventListener('storage', update)
    window.removeEventListener('weather-change', update)
  }
}

export function usePreview(adminId?: number) {
  const key = adminId ? `ufa-weather-preview:${adminId}` : null
  const preview = useSyncExternalStore(subscribe, () => {
    if (!key) return null
    try {
      return localStorage.getItem(key)
    } catch { return null }
  })
  function select({ season, mode }: Preview) {
    if (!key) return
    if (season || mode) localStorage.setItem(key, (season ?? '') + ':' + (mode ?? ''))
    else localStorage.removeItem(key)
    window.dispatchEvent(new Event('weather-change'))
  }
  return { preview: readPreview(preview), select }
}

export function useWeather(adminId?: number) {
  const { preview } = usePreview(adminId)
  // undefined means the first request is still running. A missing report is a valid fallback.
  const [observation, setObservation] = useState<Observation | null>()
  useEffect(() => {
    let controller: AbortController | undefined
    async function update() {
      const request = new AbortController()
      controller = request
      const timeout = setTimeout(() => request.abort(), 5500)
      try {
        const res = await fetch(TOURISM_API + '/weather/ufa', { signal: request.signal })
        const data: Observation | null = res.ok ? await res.json() : null
        if (controller === request) {
          setObservation(data && Object.hasOwn(weatherLabels, data.mode) && Number.isFinite(Date.parse(data.observed_at)) ? data : null)
        }
      } catch {
        if (controller === request) setObservation(null)
      } finally {
        clearTimeout(timeout)
      }
    }
    void update()
    const timer = window.setInterval(update, 5 * 60 * 1000)
    return () => { controller?.abort(); controller = undefined; clearInterval(timer) }
  }, [])
  return { ...resolveScene(observation ?? null, preview), observation, ready: observation !== undefined }
}
