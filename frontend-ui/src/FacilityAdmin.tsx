import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, Plus } from 'lucide-react'
import { CoordinatePickerMap } from './CoordinatePickerMap'
import { ThemeToggle } from './ThemeToggle'
import { fetchRegions, sendJson, type Region } from './tourismApi'
import { tripRequest } from './trips'
import { today } from './traveler'
import { inRegion } from './planning'
import { filterFacilities, kinds, label, position, type Facility, type Kind } from './facilities'
import './trips.css'
import './facilities.css'

type Draft = Omit<Facility, 'latitude' | 'longitude'> & { latitude: number | null; longitude: number | null }
const blank = (): Draft => ({
  id: 0, region_id: 0, kind: 'hotel', name: null, latitude: null, longitude: null, paid: null, address: null,
  hours: null, source: '', observed: today(), active: false,
})
const types = Object.entries(kinds).map(([k,v]) => <option value={k} key={k}>{v}</option>)

export default function FacilityAdmin() {
  const [items, setItems] = useState<Facility[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [area, setArea] = useState(0)
  const [status, setStatus] = useState('all')
  const [limit, setLimit] = useState(40)
  const [form, setForm] = useState<Draft>(blank)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    tripRequest<Facility[]>('/admin/facilities', { signal }).then(async rows => {
      const areas = await fetchRegions(signal)
      if (!signal.aborted) { setRegions(areas); setItems(rows) }
    }).catch(e => { if (!signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [])

  function change(patch: Partial<Draft>) {
    setForm(prev => ({ ...prev, ...patch }))
    setDirty(true); setSaved(false); setError('')
  }
  function open(item: Draft) {
    if (dirty && !confirm('Оставить изменения без сохранения?')) return
    setDirty(false); setError(''); setSaved(false); setForm(item)
    document.getElementById('facility-form')?.scrollIntoView({ block: 'start' })
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    const { id, ...body } = form
    setBusy(true); setError(''); setSaved(false)
    try {
      const result = await sendJson<Facility>('/admin/facilities' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', body)
      setItems([result, ...items.filter(i => i.id !== id)])
      setForm(result); setSaved(true); setDirty(false)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  const territories = regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)
  const visible = filterFacilities(items.map(item => ({ item })), regions, kind, area, search)
    .filter(({ item }) => status === 'all' || item.active === (status === 'active'))
  return <main className="trip-page facility-admin">
    <header className="place-page-header"><a className="inline-link" href="/admin"><ArrowLeft size={16} />Админ-панель</a>
      <div className="header-tools"><a className="inline-link" href="/?map=facilities#district-map">К карте ↗</a><ThemeToggle /></div></header>
    <div className="trip-body">
      <div className="trip-title"><h1>Инфраструктура</h1>
        {!!regions.length && <button disabled={busy} className="button-primary" onClick={() => open(blank())}><Plus size={16} />Новый объект</button>}
      </div>
      {!regions.length ? error ? <p role="alert">{error} <a href="/login">Войти ↗</a></p> : <p>Открываем редактор…</p> :
        <div className="facility-editor" inert={busy}>
          <section className="trip-panel">
            <input type="search" value={search} aria-label="Поиск объектов" placeholder="Название, адрес или координаты" onChange={e => setSearch(e.target.value)} />
            <select aria-label="Тип объекта в списке" value={kind} onChange={e => setKind(e.target.value)}><option value="">Все типы</option>{types}</select>
            <select aria-label="Район в списке" value={area} onChange={e => setArea(Number(e.target.value))}><option value={0}>Все территории</option>{territories}</select>
            <select aria-label="Видимость в списке" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="all">Все статусы</option><option value="active">Опубликованные</option><option value="hidden">Скрытые</option>
            </select>
            <p>Найдено · {visible.length}</p>
            <div className="facility-index">
              {visible.slice(0,limit).map(({ item }) => <button key={item.id} aria-pressed={form.id === item.id} onClick={() => open(item)}>
                <span>{!item.active && 'Скрыто · '}{label(item)}<small>{regions.find(r => r.id === item.region_id)?.name} · {position(item)}</small></span>
              </button>)}
              {limit < visible.length && <button onClick={() => setLimit(limit + 40)}>Показать ещё</button>}
            </div>
          </section>
          <form className="trip-panel" id="facility-form" onSubmit={submit}>
            <h2>{form.id ? 'Редактирование объекта' : 'Новый объект'}</h2>
            <label>Название<input maxLength={180} placeholder="Можно оставить пустым" value={form.name ?? ''} onChange={e => change({ name: e.target.value || null })} /></label>
            <label>Категория<select value={form.kind} onChange={e => change({ kind: e.target.value as Kind })}>{types}</select></label>
            <label>Территория<select required value={form.region_id || ''} onChange={e => change({ region_id: Number(e.target.value) })}>
              <option value="">Выберите территорию</option>{territories}</select></label>
            <label>Адрес<input maxLength={300} value={form.address ?? ''} onChange={e => change({ address: e.target.value || null })} /></label>
            <label>Часы работы<input maxLength={250} value={form.hours ?? ''} onChange={e => change({ hours: e.target.value || null })} /></label>
            <label>Плата за доступ<select value={String(form.paid)} onChange={e => change({ paid: e.target.value === 'null' ? null : e.target.value === 'true' })}>
              <option value="null">Неизвестно</option><option value="true">Платно</option><option value="false">Бесплатно</option>
            </select></label>
            <label>Широта<input required type="number" step="any" min={51.5} max={56.6} value={form.latitude ?? ''}
              onChange={e => change({ latitude: e.target.value ? Number(e.target.value) : null })} /></label>
            <label>Долгота<input required type="number" step="any" min={53} max={60.01} value={form.longitude ?? ''}
              onChange={e => change({ longitude: e.target.value ? Number(e.target.value) : null })} /></label>
            <div className="facility-wide"><small>Нажмите на карту, чтобы указать точку. Проверьте выбранную территорию.</small>
              <CoordinatePickerMap key={form.id} value={form} onChange={point => {
                if (!inRegion(point)) { setError('Точка вне границ карты. Выберите координаты в Башкортостане.'); return }
                change({ latitude: +point.latitude.toFixed(7), longitude: +point.longitude.toFixed(7) })
              }} /></div>
            <label className="facility-wide">Источник<input required type="url" pattern="https://.+" maxLength={1000} placeholder="https://" value={form.source} onChange={e => change({ source: e.target.value })} /></label>
            <label>Дата данных<input type="date" required max={today()} value={form.observed} onChange={e => change({ observed: e.target.value })} /></label>
            <label><input type="checkbox" checked={form.active} onChange={e => change({ active: e.target.checked })} /> Показать на карте</label>
            <button className="button-primary" type="submit" disabled={busy}><Check size={16} />{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            {error && <p role="alert" className="facility-wide">{error}</p>}
            {saved && <p role="status">Сохранено · {form.active ? 'Опубликовано' : 'Скрыто'}</p>}
          </form>
        </div>}
    </div>
  </main>
}
