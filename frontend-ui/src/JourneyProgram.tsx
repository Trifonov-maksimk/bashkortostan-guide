import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, LocateFixed, Plus, Trash2 } from 'lucide-react'
import { TripMap } from './TripMap'
import { FacilityPicker } from './FacilityPicker'
import { activity } from './facilities'
import { ExportTrack } from './TripTools'
import { fromCatalog, distance, duration } from './trips'
import { inRegion } from './planning'
import { dateLabel, schedule } from './eventUtils'
import { atPlace, atEvent, clock, emptyDay, importRoute, type Activity, type Day, type Journey, type Summary } from './journeys'
import type { EditorData } from './journeyService'

type Props = {
  plan: Journey; data: EditorData; change: (patch: Partial<Journey>) => void
  day: number; setDay: (n: number) => void; summary: Summary; retry: () => void
}

function Add({ data, append, date }: { data: EditorData; append: (stops: Activity[]) => void; date: string }) {
  const [kind, setKind] = useState('Место')
  const [value, setValue] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const shows = data.events.filter(e => e.status === 'published' && e.start_date <= date && e.end_date >= date &&
    !e.closed_days.includes((new Date(date).getUTCDay() + 6) % 7))
  const places = data.places.filter(p => (p.name + ' ' + p.region.name).toLowerCase().includes(search.trim().toLowerCase()))
  const routes = [...data.personal, ...data.routes.map(fromCatalog)]
  function add() {
    try {
      const activities = kind === 'Маршрут' ? importRoute(routes[Number(value)], data.places) :
        kind === 'Место' ? [atPlace(places.find(p => p.id === Number(value))!)] :
        kind === 'Событие' ? [atEvent(shows.find(e => e.id === Number(value))!)] :
        [{ title: value.trim(), minutes: 30 }]
      append(activities)
      setValue('')
      setSearch('')
      setError('')
    } catch (e) { setError((e as Error).message) }
  }
  return <div className="journey-add">
    <div className="journey-tabs">{['Место','Событие','Маршрут','Перерыв'].map(k =>
      <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setValue(''); setSearch(''); setError('') }}>{k}</button>)}</div>
    {kind === 'Место' && <input type="search" aria-label="Поиск места" placeholder="Поиск по названию или району" value={search}
      onChange={e => { setSearch(e.target.value); setValue('') }} />}
    {kind === 'Перерыв' ? <input placeholder="Обед, отдых, заселение…" aria-label="Название перерыва" maxLength={240} value={value} onChange={e => setValue(e.target.value)} /> :
      <select aria-label={'Добавить · ' + kind} value={value} onChange={e => setValue(e.target.value)}>
        <option value="">{kind === 'Событие' && !shows.length ? 'На эту дату нет событий' : 'Выберите из списка'}</option>
        {kind === 'Место' ? places.map(p => <option key={p.id} value={p.id}>{p.name} · {p.region.name}</option>) :
          kind === 'Событие' ? shows.map(e => <option key={e.id} value={e.id}>{e.name} · {schedule(e)}</option>) :
            routes.map((r,i) => <option key={i} value={i}>{i < data.personal.length && 'Мой · '}{r.name} · {r.stops.length} точек</option>)}
      </select>}
    <small>{kind === 'Событие' ? 'Показы на выбранный день. По умолчанию заложено 90 минут, уточните длительность.' :
      kind === 'Перерыв' ? 'Пауза в текущей точке без переезда.' : kind === 'Маршрут' ? 'Остановки добавятся по порядку. Транспорт берётся из настроек поездки.' :
      'Если время осмотра неизвестно, заложен один час.'}</small>
    <button onClick={add} disabled={!value.trim()}><Plus size={16} />Добавить в день</button>
    {error && <p role="alert">{error}</p>}
  </div>
}

function Origin({ day, update, data, fallback }: { day: Day; update: (patch: Partial<Day>) => void; data: EditorData; fallback?: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const latest = useRef(update)
  useEffect(() => { latest.current = update }, [update])
  useEffect(() => () => { active.current = false }, [])
  function locate() {
    if (!navigator.geolocation) return setError('Геолокация недоступна.')
    setBusy(true)
    active.current = true
    navigator.geolocation.getCurrentPosition(({ coords: { latitude, longitude } }) => {
      if (!active.current) return
      const point = { latitude, longitude }
      setBusy(false)
      if (!inRegion(point)) return setError('Для расчёта нужна точка в пределах региона.')
      latest.current({ origin: { point, title: 'Моя позиция', minutes: 0 } })
      setError('')
    }, () => { setBusy(false); setError('Не удалось определить позицию. Выберите место из каталога.') }, { timeout: 10000 })
  }
  return <>
    <div className="journey-depart">
      <label>Выезд<input type="time" value={day.time} onChange={e => { if (e.target.value) update({ time: e.target.value }) }} /></label>
      <label>Точка отправления<select disabled={busy} value={day.origin?.place_id ?? (day.origin?.point ? 'geo' : '')}
        onChange={e => {
          const place = data.places.find(p => p.id === Number(e.target.value))
          update({ origin: place ? { ...atPlace(place), minutes: 0 } : null })
        }}>
        <option value="">{fallback ? 'Продолжить от ' + fallback : 'Начать с первой остановки'}</option>
        {day.origin?.point && <option value="geo">{day.origin.title}</option>}
        {data.places.filter(p => p.latitude != null && p.longitude != null).map(p => <option key={p.id} value={p.id}>{p.name} · {p.region.name}</option>)}
      </select></label>
    </div>
    <button disabled={busy} onClick={locate}><LocateFixed size={16} />{busy ? 'Определяем позицию…' : 'Старт от меня'}</button>
    <small>Координаты старта войдут в план, GPX и офлайн-копию. Без выбора стартуем с первой остановки или от финиша предыдущего дня.</small>
    {error && <small role="alert">{error}</small>}
  </>
}

export function Program({ plan, day, data, change, setDay, summary, retry }: Props) {
  const [picking, setPicking] = useState<number>()
  const [mapError, setMapError] = useState('')
  const current = plan.days[day]
  const info = summary.days[day]
  const update = (patch: Partial<Day>) => change({ days: plan.days.map((d, i) => i === day ? { ...d, ...patch } : d) })
  const edit = (index: number, patch: Partial<Activity>) =>
    update({ stops: current.stops.map((s,i) => i === index ? { ...s, ...patch } : s) })
  function move(i: number, to?: number) {
    const stops = [...current.stops]
    const [stop] = stops.splice(i,1)
    if (to != null) stops.splice(to, 0, stop)
    update({ stops })
  }
  function transfer(index: number, target: number) {
    if (target === day || plan.days[target].stops.length >= 15) return
    change({ days: plan.days.map((d,i) => i === day ? { ...d, stops: d.stops.filter((_,n) => n !== index) }
      : i === target ? { ...d, stops: [...d.stops, current.stops[index]] } : d) })
    setDay(target)
  }
  return <>
    <div className="journey-tabs journey-days">
      {summary.days.map((d,i) => <button key={i} aria-pressed={day === i} onClick={() => setDay(i)}>
        День {i + 1} · {dateLabel(d.date, false)}</button>)}
      {plan.days.length < 31 && <button onClick={() => { change({ days: [...plan.days, emptyDay()] }); setDay(plan.days.length) }}>
        <Plus size={15} />Ещё день</button>}
    </div>
    <div className="journey-layout">
      <section className="trip-panel">
        <h2>{dateLabel(info.date)} · время Уфы</h2>
        <Origin key={day} day={current} update={update} data={data} fallback={!current.origin ? info.origin?.name : undefined} />
        <FacilityPicker route={info.result} origin={info.visits[0]?.point ?? undefined} full={current.stops.length >= 15}
          existing={info.visits.flatMap(v => v.point ? [v.point] : [])}
          onAdd={hit => {
            const index = hit.before == null ? -1 : info.rows.findIndex(r => r.leg === hit.before! - 1)
            const stops = [...current.stops]
            stops.splice(index < 0 ? stops.length : index, 0, activity(hit.item))
            update({ stops })
          }} />
        <Add key={info.date} data={data} date={info.date} append={added => {
          if (current.stops.length + added.length > 15) throw new Error('В день помещается до 15 остановок. Выберите другой день.')
          update({ stops: [...current.stops, ...added] })
        }} />
        <ol className="journey-stops">
          {info.rows.map((row,i) => {
            const stop = current.stops[i]
            return <li key={i}>
              {row.road && <small>В пути · {distance(row.road.distance)} · {duration(row.road.duration)}</small>}
              <div className="trip-row"><strong>{clock(row.start)} — {clock(row.end)}</strong>
                <div className="journey-actions">
                  <button aria-label={'Выше · ' + row.name} disabled={!i} onClick={() => move(i,i-1)}><ArrowUp size={15} /></button>
                  <button aria-label={'Ниже · ' + row.name} disabled={i === info.rows.length-1} onClick={() => move(i,i+1)}><ArrowDown size={15} /></button>
                  <button aria-label={'Убрать · ' + row.name} onClick={() => move(i)}><Trash2 size={15} /></button>
                </div>
              </div>
              <h3>{row.name}</h3>
              {plan.days.length > 1 && <select aria-label={'Перенести · ' + row.name} value={day}
                onChange={e => transfer(i, Number(e.target.value))}>
                {summary.days.map(d => <option key={d.index} value={d.index} disabled={d.index !== day && d.rows.length >= 15}>
                  {d.index === day ? 'День ' : 'Перенести в день '}{d.index + 1} · {dateLabel(d.date, false)}</option>)}
              </select>}
              {row.venue && <small>{row.venue}</small>}
              {row.hours && <small>{row.hours}</small>}
              {row.fixed && <small>Расчётное прибытие · {clock(row.arrival)}</small>}
              <div className="journey-times">
                <label>На месте, мин<input type="number" min={0} max={1440} value={stop.minutes || ''} placeholder="0"
                  onChange={e => edit(i, { minutes: Math.min(1440, Math.max(0, Math.round(Number(e.target.value)))) })} /></label>
                <label>Ко времени<input type="time" disabled={!!row.eventTime} value={row.fixed ?? ''} onChange={e => edit(i, { at: e.target.value || null })} /></label>
                <label>Билет, ₽/чел.<input type="number" min={0} max={1000000000} step=".01" placeholder={row.fee == null ? 'Уточнить' : String(row.fee)}
                  value={stop.ticket ?? ''} onChange={e => edit(i, { ticket: e.target.value ? Math.max(0, Number(e.target.value)) : null })} /></label>
              </div>
              {!info.pending && row.issues.map((issue,n) => <small key={n} className="journey-warning">{issue}</small>)}
            </li>
          })}
        </ol>
      </section>
      <aside className="trip-panel journey-map">
        <div className="trip-row"><h2>Путь на день</h2>
          {info.result && <ExportTrack name={plan.name + ' · ' + info.date} visits={info.visits} result={info.result} />}</div>
        {info.pending ? <p role="status">Считаем дорогу…</p> : <p>
          {info.result && distance(info.result.route.distance) + ' · в пути ' + duration(info.result.route.duration) + ' · '}
          {info.rows.length ? 'окончание ≈ ' + clock(info.finish) : 'Добавьте остановки в расписание.'}</p>}
        <button aria-pressed={picking === day} onClick={() => { setPicking(picking === day ? undefined : day); setMapError('') }}>
          <LocateFixed size={16} />{picking === day ? 'Отменить выбор старта' : 'Указать старт на карте'}</button>
        {picking === day && <small>Нажмите на карту в точке отправления. Координаты сохранятся в плане.</small>}
        {mapError && <small role="alert">{mapError}</small>}
        <TripMap visits={info.visits} result={info.result ?? null} onPick={picking === day ? point => {
          if (!inRegion(point)) { setMapError('Выберите точку в пределах региона.'); return }
          update({ origin: { title: 'Старт на карте', point, minutes: 0 } })
          setMapError('')
          setPicking(undefined)
        } : undefined} />
        {info.warnings.map(msg => <small className="journey-warning" key={msg}>{msg}</small>)}
        {!info.pending && !info.result && info.visits.length > 1 && <button onClick={retry}>Повторить расчёт</button>}
        <small>Для трека нужны две разные точки. Время по OpenStreetMap без пробок. Подходы от дороги и парковки учитывайте отдельно.</small>
      </aside>
    </div>
  </>
}
