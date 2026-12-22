import { useState } from 'react'
import { CalendarDays, Download, FileText, Plus, Share2, Trash2 } from 'lucide-react'
import { Amount } from './JourneyAmount'
import { request, type EditorData } from './journeyService'
import { calendar, downloadCalendar, sharedPlan } from './journeyExport'
import { clock, lastDay, packing, rub, type Journey, type SavedJourney, type Summary } from './journeys'
import { prepareViewer, saveSnapshot } from './pocketStore'
import { ExportTrack } from './TripTools'
import { today, visitDate } from './traveler'

type Props = { plan: Journey; summary: Summary; saved?: SavedJourney }
type Edit = { plan: Journey; change: (patch: Partial<Journey>) => void }

export function Budget({ plan, change, summary }: Edit & Props) {
  const c = plan.costs
  const values = summary.amounts
  const changeCost = (key: keyof typeof c, value: number | null) => change({ costs: { ...c, [key]: value } })
  function override(key: 'tickets' | 'fuel', label: string) {
    return <div className="journey-override">
      <label><input type="checkbox" checked={c[key] != null}
        onChange={e => changeCost(key, e.target.checked ? Math.round(values[key] * 100) / 100 : null)} /> {label} вручную</label>
      {c[key] != null && <label>Сумма на всех, ₽<Amount value={c[key]} onChange={n => changeCost(key,n)} /></label>}
    </div>
  }
  return <div className="journey-layout">
    <section className="trip-panel"><h2>Расчёт расходов</h2>
      <div className="journey-grid">
        {plan.mode === 'auto' && <>
          <label>Расход, л/100 км<Amount max={1000} value={c.consumption} onChange={n => changeCost('consumption', n)} /></label>
          <label>Цена литра, ₽<Amount value={c.litre} onChange={n => changeCost('litre', n)} /></label>
        </>}
        <label>Ночь на всех, ₽<Amount value={c.room} onChange={n => changeCost('room', n)} /></label>
        <label>Еда на человека в день, ₽<Amount value={c.meals} onChange={n => changeCost('meals', n)} /></label>
        <label>Прочее на всех, ₽<Amount value={c.other} onChange={n => changeCost('other', n)} /></label>
        <label>Лимит на поездку, ₽<Amount value={plan.budget} onChange={budget => change({ budget })} /></label>
      </div>
      {plan.mode === 'auto' && override('fuel','Топливо')}
      {override('tickets','Билеты')}
      <small>{plan.mode === 'auto' && 'В расчёте одна машина. '}Ночей в поездке — {plan.days.length - 1}. Билеты считаются по взрослому тарифу. Цену можно уточнить в каждой остановке. Нулевой лимит отключает предупреждение о перерасходе.</small>
    </section>
    <section className="trip-panel"><h2>Смета на группу</h2>
      {Object.entries({ fuel: 'Топливо', tickets: 'Билеты', lodging: 'Ночлег', meals: 'Питание', other: 'Прочее' }).map(([key,label]) =>
        <p className="journey-line" key={key}>{label}<strong>{rub(values[key as keyof typeof values])}</strong></p>)}
      <p className="journey-line">Итого<strong>{rub(summary.total)}</strong></p>
      {plan.budget > 0 && <p>Остаток · {rub(plan.budget - summary.total)}</p>}
      <small>Это оценка. Укажите расходы, которых нет в каталоге, самостоятельно.</small>
    </section>
  </div>
}

export function Checklist({ plan, change, data }: Edit & { data: EditorData }) {
  const [text, setText] = useState('')
  const list = plan.checklist
  const suggestions = packing(plan, data).filter(title => !list.some(t => t.title === title))
  function add(titles: string[]) {
    change({ checklist: [...list, ...titles.map(title => ({ title, done: false }))].slice(0,150) })
    setText('')
  }
  return <div className="journey-layout"><section className="trip-panel"><h2>Собрано · {list.filter(t => t.done).length} из {list.length}</h2>
    {list.map((task,i) => <div key={i} className="journey-line">
      <label><input type="checkbox" checked={task.done} onChange={() => change({ checklist: list.map((t,j) => i === j ? { ...t, done: !t.done } : t) })} /> {task.title}</label>
      <button aria-label={'Удалить ' + task.title} onClick={() => change({ checklist: list.filter((_,j) => i !== j) })}><Trash2 size={16} /></button></div>)}
    <form className="journey-line" onSubmit={e => { e.preventDefault(); if (text.trim()) add([text.trim()]) }}>
      <input placeholder="Что ещё взять?" aria-label="Своя вещь" maxLength={240} value={text} onChange={e => setText(e.target.value)} />
      <button disabled={list.length >= 150 || !text.trim()}><Plus size={16} />Добавить</button></form>
    {list.length >= 150 && <small>Достигнут предел в 150 вещей.</small>}
  </section>
  <section className="trip-panel"><h2>По сезону и маршруту</h2>
    {suggestions.length ? <><button className="button-primary" disabled={list.length >= 150} onClick={() => add(suggestions)}>Добавить всё</button>
      {suggestions.map(title => <button key={title} disabled={list.length >= 150} onClick={() => add([title])}><Plus size={15} />{title}</button>)}</> :
      <p>Все рекомендации добавлены.</p>}</section></div>
}

export function Exports({ plan, summary, saved }: Props) {
  const [message, setMessage] = useState('')
  const [preview, setPreview] = useState('')
  const [offlineId] = useState(() => crypto.randomUUID?.() ?? String(Date.now()))
  const key = saved ? 'plan-' + saved.id : offlineId
  const [file, setFile] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (e) { if ((e as Error).name !== 'AbortError') setMessage('Не удалось выполнить действие. ' + (e as Error).message) }
    finally { setBusy(false) }
  }
  async function offline() {
    if (!confirm('Сохранить программу, расходы, список вещей и координаты на устройстве? Их смогут открыть и после выхода из аккаунта.')) return
    await prepareViewer()
    const id = 'journey-' + key
    await saveSnapshot({ kind: 'journey', key: id, name: plan.name || 'Путешествие', saved: Date.now(), bytes: 0,
      url: saved ? '/journeys/' + saved.id : undefined, plan, summary })
    setFile('/pocket.html#' + id)
    setMessage('Копия сохранена. После изменений загрузите её заново.')
  }
  const empty = !summary.days.some(day => day.rows.length)
  return <div className="journey-layout"><section className="trip-panel">
    <h2>Путеводитель</h2>
    <small>Проверьте предупреждения и часы работы перед поездкой. Календарь использует местное время Уфы и переводит его в часовой пояс телефона.</small>
    <div className="journey-export">
      <button disabled={summary.pending || busy} onClick={() => run(async () => (await import('./journeyPdf')).guide(plan,summary))}><FileText size={18} />Скачать PDF</button>
      <button disabled={summary.pending || empty} onClick={() => downloadCalendar(calendar(plan,summary,key))}><CalendarDays size={18} />Скачать календарь ICS</button>
      <button disabled={summary.pending || busy} onClick={() => run(offline)}><Download size={18} />Сохранить без сети</button>
      <button disabled={summary.pending || empty} onClick={() => setPreview(sharedPlan(plan,summary))}><Share2 size={18} />Поделиться планом</button>
    </div>
    {preview && <><small>Проверьте названия и адреса перед отправкой. Можно убрать личные сведения.</small>
      <textarea aria-label="Текст для отправки" rows={8} value={preview} onChange={e => setPreview(e.target.value)} />
      <div className="journey-actions"><button onClick={() => run(async () => {
        await navigator.clipboard.writeText(preview); setMessage('Текст скопирован.')
      })}>Скопировать</button>
      {typeof navigator.share === 'function' && <button onClick={() => run(() => navigator.share({ text: preview }))}>Отправить…</button>}</div></>}
    {busy && <p role="status">Подготовка…</p>}
    <p role="status">{message}</p>{file && <a className="inline-link" href={file}>Открыть загрузку ↗</a>}
  </section>
  <section className="trip-panel"><h2>Расписание и треки</h2>
    {summary.days.map(day => <div key={day.index}>
      <div className="journey-line"><strong>{visitDate(day.date)}</strong>
        {day.result ? <ExportTrack name={plan.name + ' · ' + day.date} visits={day.visits} result={day.result} /> : <small>{day.pending ? 'Считаем…' : 'Без трека'}</small>}</div>
      {day.warnings.map(w => <small key={w} className="journey-warning">{w}</small>)}
      {day.rows.map((r,i) => <p key={i}>{clock(r.start)} · {r.name}<small className="journey-warning">{r.issues.join(' ')}</small></p>)}
    </div>)}</section></div>
}

export function Journal({ plan, summary, saved, dirty }: Props & { dirty: boolean }) {
  const [chosen, setChosen] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const visits = summary.days.flatMap(d => d.rows.filter((r,i,list) =>
    r.placeId && list.findIndex(x => x.placeId === r.placeId) === i).map(r => ({
      key: d.index + '-' + r.placeId, name: visitDate(d.date) + ' · ' + r.name, day: d.index, place_id: r.placeId,
    })))
  async function record() {
    setBusy(true)
    try {
      const answer = await request<{ added: number; existing: number }>('/' + saved!.id + '/journal','POST', {
        revision: saved!.revision, visits: visits.filter(v => chosen.includes(v.key)).map(v => ({ day: v.day, place_id: v.place_id })), notes,
      })
      setMessage('Новых записей — ' + answer.added + '. Уже в дневнике — ' + answer.existing + '.')
      setChosen([])
    } catch (e) { setMessage((e as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="trip-panel"><h2>Отметить посещённые места</h2>
    {plan.draft || !saved || dirty ? <p>Снимите отметку «Черновик» и сохраните план перед переносом.</p> :
      lastDay(plan) > today() ? <p>Отметки доступны с последнего дня поездки.</p> :
      !visits.length ? <p>В программе нет доступных мест каталога.</p> : <>
        <p>Выберите, где вы действительно побывали. Каждое место попадёт в паспорт и дневник. Прежние записи останутся без изменений.</p>
        {visits.map(v => <label className="journey-line" key={v.key}><input type="checkbox" checked={chosen.includes(v.key)}
          onChange={e => setChosen(e.target.checked ? [...chosen,v.key] : chosen.filter(k => k !== v.key))} />{v.name}</label>)}
        <textarea maxLength={2700} aria-label="Впечатления" placeholder="Общая заметка для новых записей" value={notes} onChange={e => setNotes(e.target.value)} />
        <button className="button-primary" disabled={!chosen.length || busy} onClick={record}>Добавить в дневник и паспорт</button>
      </>}
    <p role="status">{message}</p><a className="inline-link" href="/account#diary">Открыть дневник ↗</a>
  </section>
}
