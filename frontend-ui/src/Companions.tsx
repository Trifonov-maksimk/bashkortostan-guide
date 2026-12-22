import { useEffect, useState } from 'react'
import { Copy, Users } from 'lucide-react'
import { LoginNeeded, request } from './journeyService'
import { USER_API } from './tourismApi'
import { clock, rub, type SavedJourney, type Summary } from './journeys'
import { visitDate } from './traveler'
import { TripMap } from './TripMap'
import './trips.css'
import './community.css'

type Role = 'viewer' | 'editor'
type Member = { id: number; role: Role; alias: string | null; expires: string | null }
type Invitation = { id: number; token: string; expires: string }
const pending = 'bashgid-pending-invitation'
const roleOptions = <><option value="viewer">Только просмотр</option><option value="editor">Редактирование</option></>

export function Join() {
  const [token] = useState(() => {
    if (location.hash) return location.hash.slice(1)
    try { return sessionStorage.getItem(pending) || '' } catch { return '' }
  })
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [guest, setGuest] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(USER_API + '/users/me', { signal: ctrl.signal, credentials: 'include', cache: 'no-store' })
      .then(response => { if (response.status === 401) setGuest(true) })
      .catch(() => { /* The join endpoint also verifies the session. */ })
    return () => ctrl.abort()
  }, [])
  async function join() {
    setBusy(true); setError('')
    try {
      const result = await request<{ id: number }>('/access/join', 'POST', { token, alias: name })
      try { sessionStorage.removeItem(pending) } catch { /* Storage may be disabled. */ }
      location.replace('/journeys/' + result.id)
    } catch (e) {
      if (e instanceof LoginNeeded) setGuest(true)
      else setError((e as Error).message)
    } finally { setBusy(false) }
  }
  function login() {
    try {
      sessionStorage.setItem(pending, token)
      location.assign('/login?return=/join')
    } catch { setError('Откройте приглашение ещё раз после входа.') }
  }
  return <main className="trip-page"><div className="trip-body community-join">
    <a className="trip-back" href="/">← БашГид</a>
    <section className="trip-panel">
      <Users size={32} /><h1>Поедем вместе?</h1>
      {!/^[a-zA-Z0-9_-]{43}$/.test(token) ? <p>Ссылка неполная. Попросите владельца прислать новое приглашение.</p> :
        guest ? <><p>Войдите в аккаунт в этой вкладке, затем подтвердите участие.</p>
          <button className="button-primary" onClick={login}>Войти</button></> : <>
          <p>Вы присоединитесь к общему плану. Владелец увидит только указанное здесь имя участника. Ваш дневник останется личным.</p>
          <label className="trip-field">Имя для этой поездки<input maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
          <button className="button-primary" disabled={busy || name.trim().length < 2} onClick={join}>Присоединиться</button>
        </>}
      {error && <p role="alert">{error}</p>}
    </section>
  </div></main>
}

export function Companions({ saved, dirty }: { saved?: SavedJourney; dirty: boolean }) {
  const [members, setMembers] = useState<Member[]>()
  const [role, setRole] = useState<Role>('viewer')
  const [link, setLink] = useState<Invitation>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const path = '/' + saved?.id + '/members'
  useEffect(() => {
    if (!saved || saved.role !== 'owner') return
    const ctrl = new AbortController()
    request<Member[]>(path, 'GET', undefined, ctrl.signal).then(setMembers)
      .catch(e => { if (!ctrl.signal.aborted) setError(e.message) })
    return () => ctrl.abort()
  }, [path, saved])
  async function update(method: string, id?: number, level?: Role) {
    setBusy(true); setError('')
    try {
      const data = await request<Invitation>(path + (id ? '/' + id : ''), method, level ? { role: level } : undefined)
      if (!id) { setLink(data); setCopied(false) }
      else if (id === link?.id) setLink(undefined)
      setMembers(await request<Member[]>(path))
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  async function leave() {
    if (!confirm('Покинуть поездку? Для возвращения потребуется новое приглашение.')) return
    try {
      await request('/' + saved!.id + '/membership', 'DELETE')
      location.assign('/journeys')
    } catch (e) { setError((e as Error).message) }
  }
  if (!saved || dirty) return <p>Сохраните путешествие, чтобы управлять доступом.</p>
  if (saved.role !== 'owner') return <section className="trip-panel">
    <h2>Совместная поездка</h2><p>{saved.role === 'editor' ? 'Вы можете изменять общий план.' : 'У вас доступ для просмотра.'} Записи дневника видны только вам.</p>
    <button onClick={leave}>Покинуть поездку</button>{error && <p role="alert">{error}</p>}
  </section>
  const url = link ? location.origin + '/join#' + link.token : ''
  return <section className="trip-panel companions">
    <h2>Участники путешествия</h2>
    <p>Участники увидят весь план, включая расходы, список вещей и координаты старта. Редактор может изменять план. Только вы управляете доступом и удалением.</p>
    <p>Одноразовая ссылка действует 7 дней. Отправляйте её лично. Первый вошедший по ссылке сможет принять приглашение. Доступ сохраняется до отзыва или выхода.</p>
    <div className="journey-actions">
      <select aria-label="Права по приглашению" value={role} disabled={busy} onChange={e => setRole(e.target.value as Role)}>{roleOptions}</select>
      <button className="button-primary" disabled={busy} onClick={() => update('POST',undefined,role)}>Создать приглашение</button>
    </div>
    {link && <div className="invite-copy">
      <label>Скопируйте ссылку до закрытия вкладки<input readOnly value={url} onFocus={e => e.target.select()} /></label>
      <button onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopied(true) }
        catch { setError('Выделите ссылку и скопируйте вручную.') }
      }}><Copy size={16} />{copied ? 'Скопировано' : 'Скопировать'}</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {members?.map(m => <div className="journey-line" key={m.id}>
      <strong>{m.alias || 'Приглашение №' + m.id}</strong>
      {m.expires ? <small>{m.role === 'viewer' ? 'Просмотр' : 'Редактирование'} · до {new Date(m.expires).toLocaleString('ru-RU')}</small> :
        <select aria-label={'Права · ' + m.alias} value={m.role} disabled={busy} onChange={e => update('PATCH',m.id,e.target.value as Role)}>{roleOptions}</select>}
      <button disabled={busy} onClick={() => { if (confirm('Отозвать доступ? Уже скачанные копии останутся у участника.')) void update('DELETE',m.id) }}>
        {m.alias ? 'Закрыть доступ' : 'Отозвать приглашение'}</button>
    </div>)}
    {members && !members.length && <p>Других участников пока нет.</p>}
    <button disabled={busy} onClick={async () => {
      setBusy(true); setError('')
      try {
        const rows = await request<Member[]>(path)
        setMembers(rows)
        if (!rows.some(m => m.id === link?.id && m.expires)) setLink(undefined)
      } catch (e) { setError((e as Error).message) }
      finally { setBusy(false) }
    }}>Обновить список</button>
  </section>
}

export function ReadPlan({ summary, saved }: { summary: Summary; saved: SavedJourney }) {
  const [day, setDay] = useState(0)
  const info = summary.days[day]
  const c = summary.amounts
  return <>
    <div className="journey-tabs journey-days">
      {summary.days.map(d => <button key={d.index} aria-pressed={day === d.index} onClick={() => setDay(d.index)}>День {d.index+1} · {visitDate(d.date)}</button>)}
    </div>
    <div className="journey-layout">
      <section className="trip-panel"><h2>Программа дня</h2>
        <p>{info.time} · {info.origin?.name ?? 'Старт'}</p>
        {info.warnings.map(w => <p key={w}>{w}</p>)}
        {info.rows.map((r,i) => <p key={i}><strong>{clock(r.start)}–{clock(r.end)} · {r.name}</strong><br/>{r.venue}
          {r.fee != null && <small>Билет на человека · {rub(r.fee)}</small>}
          {r.hours && <small>{r.hours}</small>}<small>{r.issues.join(' ')}</small></p>)}
        <h2>Бюджет поездки</h2>
        <p>Топливо {rub(c.fuel)} · Билеты {rub(c.tickets)} · Ночлег {rub(c.lodging)} · Еда {rub(c.meals)} · Прочее {rub(c.other)}</p>
        <h2>Сборы</h2>{saved.plan.checklist.map((t,i) => <p key={i}>{t.done ? '✓' : '○'} {t.title}</p>)}
      </section>
      <TripMap visits={info.visits} result={info.result ?? null} />
    </div>
  </>
}
