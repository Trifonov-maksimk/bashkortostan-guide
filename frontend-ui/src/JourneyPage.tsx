import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Mountain, Plus, Trash2 } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { today, visitDate } from './traveler'
import { distance } from './trips'
import { dayAt, lastDay, phase, rub, type Journey, type SavedJourney } from './journeys'
import { editor, LoginNeeded, request, resize, useSummary, type EditorData } from './journeyService'
import { Program } from './JourneyProgram'
import { Companions, ReadPlan } from './Companions'
import { StartRoad } from './StartRoad'
import { Amount } from './JourneyAmount'
import { Budget, Checklist, Exports, Journal } from './JourneyTools'
import './trips.css'
import './journeys.css'

const params = new URLSearchParams(location.search)
const source = params.has('facility') ? '?facility=' + Number(params.get('facility')) :
  params.has('event') ? '?event=' + Number(params.get('event')) :
  params.has('place') ? '?place=' + Number(params.get('place')) : ''
const login = '/login?return=' + encodeURIComponent(location.pathname + location.search)
const draftKey = 'bashgid-journey-login'

function Collection({ records, guest }: { records: SavedJourney[]; guest: boolean }) {
  const [items, setItems] = useState(() => records.filter(item => !source || item.role !== 'viewer'))
  const [error, setError] = useState('')
  async function remove(item: SavedJourney) {
    if (!confirm('Удалить путешествие «' + item.plan.name + '»? Записи дневника и копии на устройстве сохранятся.')) return
    try {
      await request('/' + item.id + '?revision=' + item.revision, 'DELETE')
      setItems(items.filter(i => i.id !== item.id))
    } catch (e) { setError((e as Error).message) }
  }
  return <>
    <div className="trip-title"><div><span className="section-label">МОЙ БАШКОРТОСТАН</span>
      <h1>{source ? 'Добавить в путешествие' : 'Мои путешествия'}</h1></div>
      <a className="button-primary" href={'/journeys/new' + source}><Plus size={17} />Новое путешествие</a></div>
    {guest && <p>Чтобы увидеть свои планы, <a className="inline-link" href={login}>войдите в аккаунт ↗</a></p>}
    {error && <p role="alert">{error}</p>}
    {!items.length && <div className="trip-panel journey-empty"><CalendarDays size={32} />
      <h2>Куда отправимся?</h2><p>Распишите поездку по дням, добавьте интересные места и события, рассчитайте расходы и соберите вещи.</p>
      <a className="inline-link" href={'/journeys/new' + source}>Составить план <ArrowRight size={16} /></a></div>}
    {['Текущие','Запланированные','Черновики','Завершённые'].map(group => {
      const rows = items.filter(i => phase(i.plan, today()) === group)
      return !!rows.length && <section className="journey-group" key={group}><h2>{group} · {rows.length}</h2>
        <ul className="trip-list">{rows.map(item => <li key={item.id}>
          <a href={'/journeys/' + item.id + source}><strong>{item.plan.name}</strong><small>
            {visitDate(item.plan.start)} — {visitDate(lastDay(item.plan))} · Дней {item.plan.days.length} · Человек {item.plan.people}
            {item.role === 'viewer' ? ' · Только просмотр' : item.role === 'editor' ? ' · Редактор' : ''}
          </small><ArrowRight size={18} /></a>
          {!source && item.role === 'owner' && <button aria-label={'Удалить ' + item.plan.name} onClick={() => remove(item)}><Trash2 size={18} /></button>}
        </li>)}</ul></section>
    })}
  </>
}

function Planner({ data }: { data: EditorData }) {
  const [saved, setSaved] = useState(data.saved)
  const [plan, setPlan] = useState(data.plan)
  const [day, setDay] = useState(data.focus)
  const [tab, setTab] = useState('Программа')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(data.changed)
  const [notice, setNotice] = useState(data.notice)
  const [error, setError] = useState('')
  const leaving = useRef(false)
  const { summary, retry } = useSummary(plan, data)
  const viewer = saved?.role === 'viewer'
  const tabs = ['Программа', ...(viewer ? [] : ['Бюджет','Сборы']), 'В дорогу','Дневник','Участники']
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { if (!leaving.current) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function change(patch: Partial<Journey>) {
    setPlan({ ...plan, ...patch })
    setDirty(true)
    setNotice('')
    setError('')
  }
  function end(date: string) {
    const days = resize(plan, date)
    if (days) { setDay(Math.min(day, days.length - 1)); change({ days }) }
    else setError('Выберите от 1 до 31 дня. Даты не изменены.')
  }
  async function save() {
    if (!plan.name.trim()) {
      setError('Дайте путешествию название.')
      const settings = document.querySelector<HTMLDetailsElement>('.journey-settings')
      if (settings) { settings.open = true; settings.querySelector('input')?.focus() }
      return
    }
    setBusy(true)
    setError('')
    try {
      if (data.guest) {
        sessionStorage.setItem(draftKey, JSON.stringify(plan))
        leaving.current = true
        location.assign('/login?return=' + encodeURIComponent('/journeys/new?restore=1'))
        return
      }
      const item = saved ? await request<SavedJourney>('/' + saved.id, 'PATCH', { revision: saved.revision, plan })
        : await request<SavedJourney>('', 'POST', plan)
      setSaved(item)
      setPlan(item.plan)
      setDirty(false)
      history.replaceState(null, '', '/journeys/' + item.id)
      setNotice(item.plan.draft ? 'Черновик сохранён.' : 'Путешествие сохранено.')
      window.scrollTo(0,0)
    } catch (e) { setError((e as Error).message); window.scrollTo(0,0) }
    finally { setBusy(false) }
  }

  return <div inert={busy}>
    <div className="trip-title"><div><span className="section-label">{viewer ? 'ТОЛЬКО ПРОСМОТР' : saved?.role === 'editor' ? 'СОВМЕСТНАЯ ПОЕЗДКА · РЕДАКТОР' : 'МОЁ ПУТЕШЕСТВИЕ'}</span>
      <h1>{plan.name || 'Новая поездка'}</h1></div>
      {!viewer && <div className="journey-actions"><label><input type="checkbox" checked={plan.draft} onChange={e => change({ draft: e.target.checked })} /> Черновик</label>
        <button disabled={busy} className="button-primary" onClick={save}><Check size={17} />
          {data.guest ? 'Войти и сохранить' : busy ? 'Сохраняем…' : 'Сохранить'}</button></div>}</div>
    {viewer ? <p>{visitDate(plan.start)} — {visitDate(lastDay(plan))} · {plan.mode === 'auto' ? 'На машине' : 'Пешком'} · Человек {plan.people} · Бюджет {rub(plan.budget)}</p> : <>
    <div className="journey-notice" role="status">{error || notice || (dirty ? 'Изменения не сохранены' : plan.draft ?
      'Снимите отметку «Черновик», чтобы включить поездку в календарь путешествий.' : 'Статус зависит от дат поездки.')}</div>
    <details className="trip-panel journey-settings" open={!saved}>
      <summary>{visitDate(plan.start)} — {visitDate(lastDay(plan))} · {plan.mode === 'auto' ? 'На машине' : 'Пешком'} · Настройки поездки</summary>
      <div className="journey-grid">
        <label>Название<input maxLength={240} value={plan.name} placeholder="Выходные в Башкирии" onChange={e => change({ name: e.target.value })} /></label>
        <label>Транспорт<select value={plan.mode} onChange={e => change({ mode: e.target.value as Journey['mode'] })}>
          <option value="auto">На машине</option><option value="pedestrian">Пешком</option></select></label>
        <label>Начало<input type="date" min="1900-01-01" max="9998-12-31" value={plan.start} onChange={e => {
          if (e.target.value && e.target.validity.valid) change({ start: e.target.value })
        }} /></label>
        <label>Окончание<input type="date" value={lastDay(plan)} min={plan.start} max={dayAt(plan.start, 30)} onChange={e => {
          if (e.target.value && e.target.validity.valid) end(e.target.value)
        }} /></label>
        <label>Путешественники<input type="number" min="1" max="500" value={plan.people} onChange={e => change({ people: Math.min(500, Math.max(1, Math.round(Number(e.target.value)))) })} /></label>
        <label>Бюджет на всех, ₽<Amount value={plan.budget} onChange={budget => change({ budget })} /></label>
      </div>
    </details></>}
    <div className="journey-band">
      <div><small>Дней в пути</small><strong>{plan.days.length}</strong></div>
      <div><small>По дорогам</small><strong>{summary.pending ? '…' : distance(summary.metres)}</strong></div>
      <div><small>Расходы группы</small><strong>{summary.pending ? '…' : rub(summary.total)}</strong></div>
      <div><small>На человека</small><strong>{summary.pending ? '…' : rub(summary.total / plan.people)}</strong></div>
    </div>
    {!summary.pending && summary.warnings.map(w => <small key={w} className="journey-warning">{w}</small>)}
    {saved && !dirty && <StartRoad saved={saved} summary={summary} catalog={data} />}
    <nav className="journey-tabs" aria-label="Разделы путешествия">
      {tabs.map(label => <button key={label} aria-pressed={tab === label}
        onClick={() => setTab(label)}>{label}</button>)}
    </nav>
    {tab === 'Программа' && (viewer ? <ReadPlan summary={summary} saved={saved} /> :
      <Program key={day} {...{ plan, data, change, day, setDay, summary, retry }} />)}
    {tab === 'Участники' && <Companions saved={saved} dirty={dirty} />}
    {tab === 'Бюджет' && <Budget {...{ plan, summary, change }} />}
    {tab === 'Сборы' && <Checklist {...{ plan, change, data }} />}
    {tab === 'В дорогу' && <Exports {...{ plan, summary }} saved={dirty ? undefined : saved} />}
    {tab === 'Дневник' && <Journal {...{ plan, summary, saved, dirty }} />}
    {dirty && <div className="journey-bottom"><button className="button-primary" disabled={busy} onClick={save}>
      {data.guest ? 'Войти и сохранить изменения' : 'Сохранить изменения'}</button></div>}
  </div>
}

export default function JourneyPage({ page }: { page?: string }) {
  const [data, setData] = useState<EditorData>()
  const [items, setItems] = useState<SavedJourney[]>()
  const [guest, setGuest] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    async function load() {
      if (!page) {
        setItems(await request<SavedJourney[]>('', 'GET', undefined, ctrl.signal))
        return
      }
      const result = await editor(page, params, ctrl.signal)
      if (ctrl.signal.aborted) return
      if (params.has('restore') && page === 'new' && !result.guest) {
        const previous = sessionStorage.getItem(draftKey)
        if (previous) {
          result.plan = JSON.parse(previous)
          result.changed = true
          result.notice = 'План восстановлен. Нажмите «Сохранить», чтобы добавить его в аккаунт.'
          sessionStorage.removeItem(draftKey)
          history.replaceState(null, '', '/journeys/new')
        }
      }
      setData(result)
    }
    load().catch(e => {
      if (ctrl.signal.aborted) return
      if (e instanceof LoginNeeded) setGuest(true)
      else setError(e.message)
    })
    return () => ctrl.abort()
  }, [page])
  return <main className="trip-page journey">
    <header className="place-page-header"><a className="logo" href="/" aria-label="БашГид"><span className="logo-icon"><Mountain size={24} /></span>
      <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span></a>
      <div className="header-tools"><a className="inline-link" href="/events">Афиша</a><ThemeToggle /></div></header>
    <div className="trip-body">
      <a className="trip-back" href={page ? '/journeys' : guest ? '/' : '/account'}><ArrowLeft size={16} />{page ? 'Мои путешествия' : guest ? 'На главную' : 'Личный кабинет'}</a>
      {error ? <p role="alert">{error} <a href={location.href}>Повторить</a></p> : data ? <Planner data={data} /> :
        !page && (items || guest) ? <Collection records={items ?? []} guest={guest} /> :
        guest ? <a className="inline-link" href={login}>Войти в аккаунт ↗</a> : <p role="status">Открываем путешествия…</p>}
    </div>
  </main>
}
