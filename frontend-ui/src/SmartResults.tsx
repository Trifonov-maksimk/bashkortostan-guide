import { useState } from 'react'
import { ArrowRight, MapPin } from 'lucide-react'
import { distance, duration, type Mode, type Plan } from './trips'
import { departure, type Start } from './smart'
import { resolvePhotoUrl } from './tourismApi'
import './smart.css'

type Picked = {
  id: number; name: string; slug: string; region: string; image?: string | null
  reasons: string[]; warnings: string[]; stay: number; estimated: boolean; fee: number | null
}
export type Option = { distance: number; seconds: number; offroad: boolean; stops: Picked[] }
export type Suggestions = Start & { mode: Mode; return_home: boolean; routes: Option[] }

export function OpenPlan({ plan, label }: { plan: Plan; label: string }) {
  const [error, setError] = useState(false)
  function open() {
    try {
      sessionStorage.setItem('bashgid-suggestion', JSON.stringify(plan))
      location.assign('/routes/new?suggested=1')
    } catch { setError(true) }
  }
  return <>
    <button className="button-primary" type="button" onClick={open}>{label}<ArrowRight size={16} /></button>
    {error && <small role="alert">Разрешите хранение черновика в этой вкладке.</small>}
  </>
}

export function SmartResults({ trip }: { trip: Suggestions }) {
  const start = departure(trip)
  return <div className="smart-options">
    {trip.routes.map((route, index) => {
      const total = route.seconds + 60 * route.stops.reduce((sum, stop) => sum + stop.stay, 0)
      const rubles = route.stops.reduce((sum, stop) => sum + (stop.fee ?? 0), 0)
      const missing = route.stops.filter(stop => stop.fee == null).length
      const plan: Plan = { name: route.stops.map(s => s.name).join(' и ').slice(0, 200), travel_mode: trip.mode,
        stops: [start, ...route.stops.map(s => ({ attraction_id: s.id, visit_minutes: s.stay })),
          ...(trip.return_home ? [{ ...start, name: 'Возвращение · ' + start.name, source: null }] : [])] }
      const image = route.stops.find(s => s.image)?.image
      return <article className="smart-option" key={route.stops[0].id}>
        <header>
          {image && <img src={resolvePhotoUrl(image)} alt="" loading="lazy" />}
          <div><span className="section-label">ВАРИАНТ 0{index + 1}</span>
            <h3>{distance(route.distance)} · ≈ {duration(total)}</h3>
            <small>В пути {duration(route.seconds)}{trip.return_home ? ' с возвращением' : ' в одну сторону'}</small>
          </div>
        </header>
        {route.stops.map(stop => <div key={stop.id} className="smart-place">
          <MapPin size={16} />
          <div><a href={'/places/' + stop.slug} target="_blank" rel="noreferrer">{stop.name} ↗</a>
            <small>{stop.region} · {stop.estimated ? 'заложено ' : ''}{duration(stop.stay * 60)}</small>
            <span>{stop.reasons.join(' · ')}</span>
            {!!stop.warnings.length && <small>{stop.warnings.join(' · ')}</small>}
          </div>
        </div>)}
        <footer>
          <small>{missing === route.stops.length ? 'Стоимость входа неизвестна'
            : 'Билеты на взрослого · ' + (missing ? 'от ' : '') + rubles + ' ₽' + (missing ? ' · часть цен неизвестна' : '')}</small>
          {route.offroad && <small>Есть участок от дороги до места длиннее 75 м по прямой. Учтите время на подход.</small>}
          <OpenPlan plan={plan} label="Открыть в конструкторе" />
        </footer>
      </article>
    })}
  </div>
}
