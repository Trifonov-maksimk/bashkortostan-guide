import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, Heart, MapPin, X } from 'lucide-react'
import { ReviewPhotoPicker } from './PhotoEditor'
import { fetchAllPlaces } from './tourismApi'
import { today, TravelContext, TravelLoginRequired, travelRequest, useTravel, type Mark, type PlaceRef, type Target, type Travel, type Visit } from './traveler'
import './travel.css'

const account = /^\/account\/?$/.test(location.pathname)
const enabled = account || location.pathname === '/' || /^\/(places|routes)\//.test(location.pathname) || /^\/discover\/?$/.test(location.pathname)
  || (location.pathname.startsWith('/community') && new URLSearchParams(location.search).get('tab') === 'videos')
type Draft = { place?: PlaceRef; visit?: Visit }

export function TravelProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Travel>()
  const [failure, setFailure] = useState<Error>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const serial = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++serial.current
    try {
      const next = await travelRequest<Travel>(account ? '?passport=true' : '')
      if (seq === serial.current) {
        setData(next)
        setFailure(undefined)
      }
    } catch (err) {
      if (seq === serial.current) {
        setData(undefined)
        if (err instanceof TravelLoginRequired) setDraft(undefined)
        setFailure(err instanceof Error ? err : new Error('Не удалось обновить паспорт.'))
      }
    }
  }, [])
  useEffect(() => {
    if (!enabled) return
    const resume = () => { void refresh() }
    const initial = window.setTimeout(resume, 0)
    window.addEventListener('focus', resume)
    return () => { clearTimeout(initial); window.removeEventListener('focus', resume) }
  }, [refresh])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  function allowed() {
    if (data) return true
    if (failure instanceof TravelLoginRequired) {
      location.assign('/login?return=' + encodeURIComponent(location.pathname + location.search + location.hash))
    } else {
      setNotice('Обновляем данные. Повторите действие.')
      void refresh()
    }
    return false
  }
  async function mutate(path: string, options: RequestInit) {
    setBusy(true)
    try {
      await travelRequest(path, options)
      await refresh()
    } finally { setBusy(false) }
  }
  function mark(kind: Target, id: number, field: Mark, value: boolean) {
    if (!allowed() || busy) return
    mutate('/marks/' + kind + '/' + id, {
      method: 'PATCH', body: JSON.stringify({ field, value }), headers: { 'Content-Type': 'application/json' },
    }).catch(reason => setNotice(reason.message))
  }
  function remove(visit: Visit) {
    if (busy || !confirm('Удалить запись «' + visit.name + '» вместе с фотографиями?')) return
    mutate('/visits/' + visit.id, { method: 'DELETE' })
      .then(() => setNotice('Запись удалена')).catch(reason => setNotice(reason.message))
  }
  const record = (place?: PlaceRef, visit?: Visit) => {
    if (allowed()) setDraft({ place, visit })
  }
  return <TravelContext.Provider value={{ data, busy, error: failure?.message ?? '', refresh, mark, record, remove }}>
    {children}
    {draft && <VisitEditor {...draft} busy={busy} close={() => setDraft(undefined)} save={async body => {
      await mutate('/visits' + (draft.visit ? '/' + draft.visit.id : ''), { method: draft.visit ? 'PATCH' : 'POST', body })
      setDraft(undefined)
      setNotice('Запись сохранена в дневнике')
    }} />}
    {notice && <div className="travel-notice" role="status">{notice}</div>}
  </TravelContext.Provider>
}

export function VisitEditor({ place, visit, busy, save, close, fixedDate }: Draft & {
  fixedDate?: boolean
  busy: boolean; save: (form: FormData) => Promise<void>; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [photos, setPhotos] = useState<(string | File)[]>(visit?.photos ?? [])
  const [places, setPlaces] = useState<PlaceRef[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    const controller = new AbortController()
    if (!place && !visit) fetchAllPlaces(controller.signal).then(setPlaces)
      .catch(() => { if (!controller.signal.aborted) setError('Не удалось загрузить список мест.') })
    return () => { controller.abort(); element.close() }
  }, [place, visit])
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    if (!form.get('rating')) form.delete('rating')
    photos.forEach(photo => form.append(typeof photo === 'string' ? 'keep' : 'files', photo))
    setError('')
    try { await save(form) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Не удалось сохранить запись.') }
  }
  return <dialog ref={dialog} className="visit-editor" aria-labelledby="visit-title"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={submit}>
      <div className="travel-line"><span className="section-label">ЛИЧНЫЙ ДНЕВНИК</span>
        <button className="travel-btn" type="button" aria-label="Закрыть" disabled={busy} onClick={close}><X size={17} /></button>
      </div>
      <h2 id="visit-title">{visit?.name ?? place?.name ?? 'Новое посещение'}</h2>
      {visit || place ? <input type="hidden" name="attraction_id" value={visit?.attraction_id ?? place?.id} />
        : <label>Место<select name="attraction_id" required defaultValue="">
          <option value="">Выберите место</option>
          {places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>}
      <div className="visit-fields">
        <label>Дата посещения<input name="visited_on" type="date" readOnly={fixedDate} required min="1900-01-01" max={today()} defaultValue={visit?.visited_on ?? today()} /></label>
        <label>Личная оценка<select name="rating" defaultValue={visit?.rating ?? ''}>
          <option value="">Без оценки</option>
          {[5,4,3,2,1].map(n => <option key={n} value={n}>{n} из 5</option>)}
        </select></label>
      </div>
      <label>Заметка<textarea name="notes" rows={3} maxLength={3000} placeholder="Чем запомнилась поездка?" defaultValue={visit?.notes} /></label>
      <ReviewPhotoPicker diary busy={busy} photos={photos} change={setPhotos} />
      <small>Дневник и оценки видны только вам. Одно место можно отметить один раз в день.</small>
      {error && <div role="alert">{error}</div>}
      <button type="submit" className="button-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить в дневнике'}</button>
    </form>
  </dialog>
}

type Item = { kind: Target; id: number; name: string }
export function Favorite({ kind, id, name, compact }: Item & { compact?: boolean }) {
  const { data, mark, busy } = useTravel()
  const selected = !!(kind === 'places' ? data?.favorites.includes(id) :
    data?.routes.some(r => r.id === id && r.kind === kind && r.favorite))
  const label = selected ? 'Убрать из избранного' : 'В избранное'
  return <button type="button" aria-pressed={selected} title={label} aria-label={label + ' · ' + name}
    className={'travel-btn travel-heart' + (compact ? ' compact' : '')}
    disabled={busy} onClick={() => mark(kind, id, 'favorite', !selected)}>
    <Heart size={18} fill={selected ? 'currentColor' : 'none'} />{!compact && (selected ? 'В избранном' : label)}
  </button>
}

export function PlaceActions({ place }: { place: PlaceRef }) {
  const { data, mark, busy, record } = useTravel()
  const wanted = !!data?.wanted.includes(place.id)
  const visited = data?.visited.includes(place.id)
  return <div className="travel-actions">
    <Favorite kind="places" {...place} />
    <button type="button" className="travel-btn" disabled={busy} aria-pressed={wanted}
      onClick={() => mark('places', place.id, 'wanted', !wanted)}>
      <MapPin size={16} />{visited ? 'Хочу вернуться' : 'Хочу посетить'}
    </button>
    <button type="button" className="travel-btn" disabled={busy} onClick={() => record(place)}>
      <BookOpen size={16} />{visited ? 'Добавить визит' : 'Отметить посещение'}
    </button>
    {visited && <a className="inline-link" href="/account#diary"><Check size={16} /> В дневнике</a>}
  </div>
}

export function TripActions({ kind, id, name }: Item) {
  const { data, mark, busy } = useTravel()
  const done = !!data?.routes.some(r => r.kind === kind && r.id === id && r.completed)
  return <div className="travel-actions">
    <Favorite kind={kind} id={id} name={name} />
    <button type="button" className="travel-btn" disabled={busy} aria-pressed={done}
      onClick={() => mark(kind, id, 'completed', !done)}>
      <Check size={16} />{done ? 'Маршрут пройден' : 'Отметить пройденным'}
    </button>
  </div>
}
