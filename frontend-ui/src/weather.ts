import { useEffect, useState, useSyncExternalStore } from 'react'
import { TOURISM_API } from './tourismApi'

const conditions = {
  partly: 'Малооблачно', cloudy: 'Облачно', overcast: 'Пасмурно',
  rain: 'Дождь', snow: 'Снег', sleet: 'Мокрый снег', fog: 'Туман', storm: 'Гроза', hail: 'Град',
}
export const weatherLabels = { clear: 'Ясно', ...conditions }
export type WeatherMode = keyof typeof weatherLabels
export const previewLabels = { clear: 'Ясно летом', winterClear: 'Ясно зимой', ...conditions }
type PreviewMode = keyof typeof previewLabels
type Observation = { mode: WeatherMode, temperature: number, observed_at: string }

const ufaMonth = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Yekaterinburg', month: 'numeric' })

function isWinter(observation: Observation) {
  const month = Number(ufaMonth.format(new Date(observation.observed_at)))
  return month === 12 || month <= 2 || ((month === 11 || month === 3) && observation.temperature <= 0)
}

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
      const mode = localStorage.getItem(key)
      return mode && Object.hasOwn(previewLabels, mode) ? mode as PreviewMode : null
    } catch { return null }
  })
  function select(mode: string) {
    if (!key) return
    if (Object.hasOwn(previewLabels, mode)) localStorage.setItem(key, mode)
    else localStorage.removeItem(key)
    window.dispatchEvent(new Event('weather-change'))
  }
  return { preview, select }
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
  const mode = preview === 'winterClear' ? 'clear' : preview ?? observation?.mode
  const winter = preview ? preview === 'winterClear' : observation?.mode === 'clear' && isWinter(observation)
  return { mode, winter, preview, observation }
}
