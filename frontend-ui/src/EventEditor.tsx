import { useEffect, useState, type FormEvent } from 'react'
import { Check, Plus } from 'lucide-react'
import { fetchAllPlaces, fetchRegions, sendJson, type Attraction, type Region } from './tourismApi'
import { today } from './traveler'
import { categories, hasOpenDay, statuses, weekdays, schedule, type EventData, type Listing } from './eventUtils'
import { useCalendar } from './useCalendar'

function formValues(item?: Listing): EventData {
  return {
    name: item?.name ?? '', description: item?.description ?? '', venue: item?.venue ?? '',
    category: item?.category ?? 'festival', status: item?.status ?? 'draft',
    region_id: item?.region_id ?? 0, attraction_id: item?.attraction_id ?? null,
    start_date: item?.start_date ?? today(), end_date: item?.end_date ?? today(),
    start_time: item?.start_time?.slice(0, 5) ?? null, closed_days: item?.closed_days ?? [],
    price: item?.price ?? null, source: item?.source ?? '', checked: item?.checked ?? today(),
  }
}

export function EventEditor() {
  const { data, error } = useCalendar<Listing[]>('/admin/events')
  if (error) return <><p role="alert">{error}</p><a className="inline-link" href="/login">Войти</a></>
  if (!data) return <p role="status">Загружаем афишу…</p>
  return <Editor initial={data} />
}

function Editor({ initial }: { initial: Listing[] }) {
  const [items, setItems] = useState(initial)
  const [id, setId] = useState<number>()
  const [fields, setFields] = useState(() => formValues())
  const [regions, setRegions] = useState<Region[]>([])
  const [places, setPlaces] = useState<Attraction[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    Promise.all([fetchRegions(ctrl.signal), fetchAllPlaces(ctrl.signal)]).then(([regions, places]) => {
      setRegions(regions)
      setPlaces(places)
    }).catch(() => {
      if (!ctrl.signal.aborted) setError('Не удалось загрузить каталог площадок. Обновите страницу.')
    })
    return () => ctrl.abort()
  }, [])

  function change(patch: Partial<EventData>) {
    setFields({ ...fields, ...patch })
    setError('')
    setSuccess('')
  }

  function open(item?: Listing) {
    setId(item?.id)
    change(formValues(item))
    document.getElementById('event-form')?.scrollIntoView({ block: 'start' })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!hasOpenDay(fields)) {
      setError('Все даты попали на выходные площадки. Проверьте период и дни работы.')
      return
    }
    setBusy(true)
    setSuccess('')
    setError('')
    try {
      const saved = await sendJson<Listing>(id ? '/admin/events/' + id : '/admin/events', id ? 'PATCH' : 'POST', fields)
      setItems([saved, ...items.filter(i => i.id !== saved.id)])
      setFields(formValues(saved))
      setId(saved.id)
      setSuccess('Изменения сохранены. ' + statuses[saved.status])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить событие.')
    } finally {
      setBusy(false)
    }
  }

  const venues = places.filter(place => place.region_id === fields.region_id)
  const unavailable = fields.attraction_id && !venues.some(p => p.id === fields.attraction_id)
  return <>
    <div className="trip-title"><h1>Управление афишей</h1>
      <button className="button-primary" disabled={busy} onClick={() => open()}><Plus size={17} />Новое событие</button></div>
    <div className="event-admin" inert={busy}>
      <div className="trip-panel event-index">{items.map(item =>
        <button key={item.id} aria-pressed={item.id === id} onClick={() => open(item)}>
          <span>{item.name}<small>{schedule(item)} · {item.region.name} · {statuses[item.status]}</small></span>
        </button>)}
        {!items.length && <p>Анонсов пока нет.</p>}
      </div>
      <form className="trip-panel event-form" id="event-form" onSubmit={submit}>
        <h2>{id ? 'Редактирование события' : 'Новое событие'}</h2>
        <label className="trip-field wide">Название<input required minLength={2} maxLength={200} value={fields.name} onChange={e => change({ name: e.target.value })} /></label>
        <label className="trip-field">Тип события<select value={fields.category} onChange={e => change({ category: e.target.value as EventData['category'] })}>
          {Object.entries(categories).map(([k, title]) => <option key={k} value={k}>{title}</option>)}
        </select></label>
        <label className="trip-field">Стоимость<input placeholder="Уточняйте у организатора" maxLength={150} value={fields.price ?? ''} onChange={e => change({ price: e.target.value || null })} /></label>
        <label className="trip-field wide">Описание<textarea required minLength={10} maxLength={5000} rows={4} value={fields.description} onChange={e => change({ description: e.target.value })} /></label>
        <label className="trip-field">Город или район<select required value={fields.region_id || ''} onChange={e => change({ region_id: Number(e.target.value), attraction_id: null })}>
          <option value="">Выберите территорию</option>
          {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
        <label className="trip-field">Место в каталоге<select value={fields.attraction_id ?? ''} onChange={e => change({ attraction_id: Number(e.target.value) || null })}>
          <option value="">Без привязки</option>
          {!!unavailable && <option value={fields.attraction_id!} disabled>Недоступно, выберите другое место</option>}
          {venues.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="trip-field wide">Площадка и адрес<input required minLength={2} maxLength={300} value={fields.venue} onChange={e => change({ venue: e.target.value })} /></label>
        <label className="trip-field">Начало<input required type="date" value={fields.start_date} onChange={e => {
          const start = e.target.value
          change({ start_date: start, end_date: fields.start_date === fields.end_date || fields.end_date < start ? start : fields.end_date })
        }} /></label>
        <label className="trip-field">Окончание включительно<input required type="date" min={fields.start_date} value={fields.end_date} onChange={e => change({ end_date: e.target.value })} /></label>
        <label className="trip-field">Время по Уфе, если известно<input type="time" value={fields.start_time ?? ''} onChange={e => change({ start_time: e.target.value || null })} /></label>
        <fieldset><legend>Выходные дни</legend>{weekdays.map((name, n) =>
          <label key={n}><input type="checkbox" checked={fields.closed_days.includes(n)} onChange={e => change({
            closed_days: e.target.checked ? [...fields.closed_days, n].sort() : fields.closed_days.filter(d => d !== n),
          })} />{name}</label>)}</fieldset>
        <label className="trip-field wide">Ссылка на анонс организатора<input type="url" placeholder="https://" required pattern="https://.+" maxLength={1000} value={fields.source} onChange={e => change({ source: e.target.value })} /></label>
        <label className="trip-field">Дата проверки<input type="date" required max={today()} value={fields.checked} onChange={e => change({ checked: e.target.value })} /></label>
        <label className="trip-field">Статус<select value={fields.status} onChange={e => change({ status: e.target.value as EventData['status'] })}>
          {Object.entries(statuses).map(([k, title]) => <option key={k} value={k}>{title}</option>)}
        </select></label>
        <small className="wide">Черновик виден только администраторам. При отмене анонс остаётся в афише с отметкой об отмене.</small>
        <div className="wide trip-actions">
          <button className="button-primary" disabled={busy || !!unavailable || !regions.length}><Check size={16} />{busy ? 'Сохраняем…' : 'Сохранить'}</button>
          {id && items.find(i => i.id === id)?.status !== 'draft' && <a className="inline-link" href={'/events/' + id}>Открыть событие ↗</a>}
        </div>
        {error && <p className="wide" role="alert">{error}</p>}
        {success && <p className="wide" role="status">{success}</p>}
      </form>
    </div>
  </>
}
