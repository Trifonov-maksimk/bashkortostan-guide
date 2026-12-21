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
  const [observation, setObservation] = useState<Observation | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function update() {
      try {
        const res = await fetch(TOURISM_API + '/weather/ufa', { signal: controller.signal })
        const data: Observation | null = res.ok ? await res.json() : null
        setObservation(data && Object.hasOwn(weatherLabels, data.mode) && Number.isFinite(Date.parse(data.observed_at)) ? data : null)
      } catch {
        if (!controller.signal.aborted) setObservation(null)
      }
    }
    void update()
    const timer = window.setInterval(update, 5 * 60 * 1000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [])
  return { ...resolveScene(observation, preview), observation }
}
