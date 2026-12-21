import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Cloud, CloudFog, CloudHail, CloudLightning, CloudRain, CloudSun, Snowflake, Sun } from 'lucide-react'
import { usePreview, type useWeather } from './weather'
import { seasons, weatherLabels, type Preview, type Season, type WeatherMode } from './seasons'
import './weather.css'

const icons = {
  clear: Sun, partly: CloudSun, cloudy: Cloud, overcast: Cloud, fog: CloudFog,
  snow: Snowflake, sleet: Snowflake, rain: CloudRain, storm: CloudLightning, hail: CloudHail,
}

export function WeatherControls({ adminId }: { adminId: number }) {
  const { preview, select } = usePreview(adminId)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const Icon = preview.mode ? icons[preview.mode] : CloudSun
  const active = preview.season || preview.mode
  const selection = [preview.season && seasons[preview.season], preview.mode && weatherLabels[preview.mode]]
    .filter(Boolean).join(' · ')
  const update = (next: Preview) => {
    try { select(next); setError(false) } catch { setError(true) }
  }
  return <section className="weather-controls">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon size={18} />Погода на главной · {selection || 'Авто'}<ChevronDown size={16} />
    </button>
    {open && <div>
      <p>Предпросмотр виден только вам в этом браузере. Автоматически сезон определяется по времени Уфы, погода — по сводке аэропорта.</p>
      <fieldset>
        <legend>Время года</legend>
        <div className="weather-options">
          <button type="button" aria-pressed={!preview.season} onClick={() => update({ mode: preview.mode })}>Авто</button>
          {Object.entries(seasons).map(([season, label]) => <button key={season} type="button"
            aria-pressed={preview.season === season} onClick={() => update({ ...preview, season: season as Season })}>
            {label}
          </button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Погода</legend>
        <div className="weather-options">
          <button type="button" aria-pressed={!preview.mode} onClick={() => update({ season: preview.season })}>Авто</button>
          {Object.entries(weatherLabels).map(([mode, label]) => <button key={mode} type="button"
            aria-pressed={preview.mode === mode} onClick={() => update({ ...preview, mode: mode as WeatherMode })}>
            {label}
          </button>)}
        </div>
      </fieldset>
      {active && <button type="button" onClick={() => update({})}>Сбросить предпросмотр</button>}
      {error && <p role="alert">Браузер не разрешил сохранить выбор.</p>}
      <a href="/" target="_blank" rel="noreferrer">Посмотреть на главной ↗</a>
    </div>}
  </section>
}

export function WeatherBadge({ mode, season, preview, observation }: ReturnType<typeof useWeather>) {
  if (!mode && !preview) return null
  const Icon = mode ? icons[mode] : CloudSun
  const condition = mode ? weatherLabels[mode] : 'Нет сводки'
  const time = observation && new Date(observation.observed_at).toLocaleTimeString('ru-RU', {
    timeZone: 'Asia/Yekaterinburg', hour: '2-digit', minute: '2-digit',
  })
  return <a className="weather-badge" href={preview ? '/admin' : 'https://tgftp.nws.noaa.gov/data/observations/metar/stations/UWUU.TXT'}
    target={preview ? undefined : '_blank'} rel="noreferrer"
    title={preview ? 'Выбрать погоду в админ-панели' : `Аэропорт Уфы · ${time} по местному времени · METAR UWUU`}>
    <Icon size={17} />
    {preview ? `Предпросмотр · ${seasons[season]} · ${condition}` : `Уфа · ${observation?.temperature} °C · ${condition}`}
  </a>
}

// Draw behind Toratau so the ridge conceals the end of each discharge.
export function Lightning() {
  return <div className="storm-sky" aria-hidden="true">
    <svg viewBox="0 0 600 700" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeLinejoin="round">
      <g className="lightning">
        <path strokeWidth="2.6" d="M421 -8 401 39 409 47 393 79 394 88 367 123 373 129 350 155 347 177 331 198 358 191 337 231 344 245 309 293 308 308 296 328 300 330 274 370 273 393 251 434 252 453 222 497 199 576 137 700" />
        <path d="M367 123 344 138 320 143 304 169 265 197 262 215 236 247 M304 169 262 183 235 177 209 193 M344 245 355 272 385 304 388 315 420 344 431 375 M385 304 412 318 440 312 466 320 M274 370 251 383 231 381 204 399 180 402 141 438" />
      </g>
      <g className="lightning lightning-far">
        <path strokeWidth="2" d="M205 -9 239 41 233 50 267 68 270 90 283 99 302 140 327 151 310 153 339 202 335 214 377 274 399 283 387 314 398 319 410 355 405 367 430 432 429 439 461 512 471 591 522 700" />
        <path d="M302 140 328 127 355 131 408 105 438 110 M339 202 304 225 302 252 289 262 286 286 254 310 M387 314 425 337 448 334 467 356 490 361 531 408 M467 356 479 386 488 390 499 417" />
      </g>
    </svg>
  </div>
}

const wind = { spring: .13, summer: .07, autumn: .32, winter: .22 }

function Precipitation({ mode, season }: { mode: WeatherMode, season: Season }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const hail = mode === 'hail'
    const slant = wind[season] + (mode === 'storm' ? .16 : 0)
    const drops = Array.from({ length: mode === 'storm' ? 750 : 430 }, () => ({
      x: Math.random(), y: Math.random(), depth: .3 + Math.random() * .7,
      flake: mode === 'snow' || (mode === 'sleet' && Math.random() < .5),
    }))
    let frame = 0
    let last = 0
    let visible = true
    const draw = (now: number) => {
      const dt = Math.min(.05, (now - last) / 1000)
      last = now
      const { width, height } = canvas
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = ctx.strokeStyle = '#f6fcff'
      const count = Math.ceil(drops.length * Math.min(1, width / 1200))
      for (let i = 0; i < count; i++) {
        const drop = drops[i]
        const { flake, depth } = drop
        const speed = flake ? 90 : hail ? 560 : 850
        const drift = -speed * slant + (flake ? 24 * Math.sin(now / 1600 + drop.y * 5) : 0)
        drop.y = (drop.y + dt * depth * speed / height) % 1
        drop.x = (drop.x + dt * depth * drift / width + 1) % 1
        const x = drop.x * width
        const y = drop.y * height
        ctx.globalAlpha = depth * (flake || hail ? .94 : .6)
        ctx.beginPath()
        if (flake || hail) {
          ctx.arc(x, y, (hail ? 3 : 2.8) * depth, 0, Math.PI * 2)
          ctx.fill()
        } else {
          ctx.lineWidth = depth * 1.4
          ctx.moveTo(x, y)
          ctx.lineTo(x + 22 * slant * depth, y - 22 * depth)
          ctx.stroke()
        }
      }
      if (visible && !reduce.matches) frame = requestAnimationFrame(draw)
    }
    const reset = () => {
      cancelAnimationFrame(frame)
      canvas.width = Math.max(1, canvas.clientWidth)
      canvas.height = Math.max(1, canvas.clientHeight)
      draw(performance.now())
    }
    const resize = new ResizeObserver(reset)
    resize.observe(canvas)
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; reset() })
    observer.observe(canvas)
    reduce.addEventListener('change', reset)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      observer.disconnect()
      reduce.removeEventListener('change', reset)
    }
  }, [mode, season])
  return <canvas ref={ref} aria-hidden="true" />
}

export function WeatherLayer({ mode, season }: { mode?: WeatherMode, season: Season }) {
  if (!mode || mode === 'clear' || mode === 'partly') return null
  return <div className="weather-layer" aria-hidden="true">
    {['rain', 'snow', 'sleet', 'hail', 'storm'].includes(mode) && <Precipitation mode={mode} season={season} />}
  </div>
}
