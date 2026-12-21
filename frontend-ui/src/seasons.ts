export const seasons = { spring: 'Весна', summer: 'Лето', autumn: 'Осень', winter: 'Зима' }
export type Season = keyof typeof seasons
export const weatherLabels = {
  clear: 'Ясно', partly: 'Малооблачно', cloudy: 'Облачно', overcast: 'Пасмурно',
  rain: 'Дождь', snow: 'Снег', sleet: 'Мокрый снег', fog: 'Туман', storm: 'Гроза', hail: 'Град',
}
export type WeatherMode = keyof typeof weatherLabels
export type Observation = { mode: WeatherMode, temperature: number, observed_at: string }
export type Preview = { season?: Season, mode?: WeatherMode }

const ufaMonth = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Yekaterinburg', month: 'numeric' })

export function seasonInUfa(date: Date, temperature?: number): Season {
  const month = Number(ufaMonth.format(date))
  if (month === 12 || month <= 2 ||
    ((month === 11 || month === 3) && temperature !== undefined && temperature <= 0)) return 'winter'
  if (month <= 5) return 'spring'
  if (month <= 8) return 'summer'
  return 'autumn'
}

export function readPreview(value: string | null): Preview {
  if (!value) return {}
  // Older admin selections stored just one weather code.
  if (value === 'winterClear') return { season: 'winter', mode: 'clear' }
  if (value === 'clear') return { season: 'summer', mode: 'clear' }
  const [season, mode] = value.includes(':') ? value.split(':') : ['', value]
  return {
    season: Object.hasOwn(seasons, season) ? season as Season : undefined,
    mode: Object.hasOwn(weatherLabels, mode) ? mode as WeatherMode : undefined,
  }
}

export function resolveScene(observation: Observation | null, overrides: Preview, now = new Date()) {
  const season = overrides.season ?? seasonInUfa(
    observation ? new Date(observation.observed_at) : now, observation?.temperature,
  )
  const mode = overrides.mode ?? observation?.mode
  return { season, mode, preview: !!(overrides.season || overrides.mode) }
}
