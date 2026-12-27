import { useEffect, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { activity, kinds, label, type Facility } from './facilities'
import { destination } from './planning'
import { fetchAllPlaces, type Attraction } from './tourismApi'
import { distance, tripRequest, type Point } from './trips'
import { rub } from './journeys'
import { today } from './traveler'
import { categories, ledger, markStop, metres, moveStop, type Category, type Change, type Progress, type RoadStop } from './road'

type Props = { p: Progress; change: Change }
export function Program({ p, change, edit }: Props & { edit: (s: RoadStop) => void }) {
  const day = p.stops.filter(s => s.day === p.day)
  const next = day.find(s => s.status === 'planned')
  function replace(s: RoadStop, patch: Partial<RoadStop>) {
    change({ stops: p.stops.map(row => row.id === s.id ? { ...row, ...patch } : row) })
  }
  return <section className="road-panel">
    <h2>Программа дня</h2>
    {!day.length && <p>Свободный день. Добавьте места из раздела «Рядом».</p>}
    {day.map((s,i) => <div key={s.id} className="road-stop" data-status={s.status}>
      <span className="eyebrow">{s.status === 'visited' ? '✓ Посещено' : s.status === 'skipped' ? 'Пропущено' : s === next ? 'В пути' : 'Запланировано'}</span>
      <h3>{s.name}</h3>
      <div className="road-buttons">
        {s.status === 'planned' ? <>
          <button aria-label={'Выше · ' + s.name} disabled={!i} onClick={() => change({ stops: moveStop(p.stops,s.id,day[i-1].id) })}><ArrowUp size={16}/></button>
          <button aria-label={'Ниже · ' + s.name} disabled={i===day.length-1} onClick={() => change({ stops: moveStop(p.stops,s.id,day[i+1].id) })}><ArrowDown size={16}/></button>
          <button disabled={s.minutes>=1440} onClick={() => replace(s,{ minutes: Math.min(1440,s.minutes+15) })}>{s.minutes} мин · +15</button>
          {p.day<30 && <button onClick={() => change({ days:Math.max(p.days,p.day+2),
            stops:p.stops.map(row => row.id===s.id ? {...row,day:p.day+1} : row) })}>На следующий день</button>}
          <button onClick={() => change({ stops:markStop(p,s.id,'skipped',today()) })}>Пропустить</button>
        </> : <>
          {s.visited && s.place && (s.diary ? <button onClick={() => edit(s)}>Фото, заметка и оценка</button> :
            <button onClick={() => replace(s,{ diary:true })}>В дневник</button>)}
          {s.diary && <button onClick={() => replace(s,{diary:false})}>Отключить перенос</button>}
          <button onClick={() => change({ stops:markStop(p,s.id,'planned',today()) })}>Вернуть в план</button>
        </>}
      </div>
      {s.diary && <small>Отметка попадёт в ваш дневник при синхронизации. Уже созданная запись сохранится при отмене.</small>}
    </div>)}
  </section>
}

export function Nearby({ p, change, origin, online, added }: Props & { origin?: Point; online: boolean; added: () => void }) {
  const [places,setPlaces] = useState<Attraction[]>([])
  const [facilities,setFacilities] = useState<Facility[]>()
  const [kind,setKind] = useState('places')
  const [error,setError] = useState('')
  useEffect(() => {
    if (!online) return
    const ctrl = new AbortController()
    const signal = ctrl.signal
    Promise.all([fetchAllPlaces(signal),tripRequest<Facility[]>('/facilities',{signal})]).then(([a,b]) => {
      setPlaces(a); setFacilities(b); setError('')
    }).catch(e => { if (!signal.aborted) setError(e.message) })
    return () => ctrl.abort()
  }, [online])
  const anchor = origin ?? p.stops.find(s => s.day === p.day && s.status === 'planned' && s.point)?.point
  const rows = (kind === 'places' ? places.map(a => ({
    name:a.name, point:destination(a,p.mode).point, minutes:a.duration_minutes ?? 45, place:a.id, region:a.region_id,
  })) : facilities?.filter(f => f.kind === kind).map(f => ({
    name:label(f), point:{latitude:f.latitude,longitude:f.longitude}, minutes:activity(f).minutes, place:null, region:f.region_id,
  })) ?? []).flatMap(row => row.point && anchor ? [{...row, dist:metres(anchor,row.point)}] : [])
    .sort((a,b) => a.dist-b.dist).slice(0,12)
  function insert(row: typeof rows[number]) {
    const stops = [...p.stops]
    const index = stops.findIndex(s => s.day === p.day && s.status === 'planned')
    stops.splice(index < 0 ? stops.length : index,0,{ id:crypto.randomUUID(),name:row.name, point:row.point, place:row.place,
      day:p.day, minutes:Math.min(1440,row.minutes), region:row.region, diary:false, status:'planned', visited:null })
    change({stops}); added()
  }
  return <section className="road-panel"><h2>Что рядом</h2>
    <label>Категория<select value={kind} onChange={e => setKind(e.target.value)}>
      <option value="places">Достопримечательности</option>
      {Object.entries(kinds).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <small>Расстояние по прямой {origin ? 'от вас' : 'от ближайшей по плану точки'}. Новая остановка станет следующей только в вашей программе.</small>
    {!anchor ? <p>Включите GPS на вкладке «Маршрут».</p> : !online ? <p>Для поиска нужна сеть.</p> : error ? <p>{error}</p> :
      !facilities ? <p>Ищем поблизости…</p> : rows.map((row,i) => <div className="road-row" key={i}>
        <div><strong>{row.name}</strong><small>{distance(row.dist)}</small></div>
        <button disabled={p.stops.length>=465} onClick={() => insert(row)} aria-label={'Добавить · '+row.name}><Plus size={18}/></button>
      </div>)}
  </section>
}

export function Expenses({p,change}: Props) {
  const [category,setCategory] = useState<Category>('fuel')
  const [payer,setPayer] = useState(0)
  const [amount,setAmount] = useState('')
  const [note,setNote] = useState('')
  const {rows,total,plan,shares} = ledger(p)
  function submit(e:FormEvent) {
    e.preventDefault()
    const cost = Math.round(Number(amount.replace(',','.'))*100)
    if (!Number.isSafeInteger(cost) || cost<=0 || cost>1e11) return
    change({expenses:[...p.expenses,{id:crypto.randomUUID(),date_paid:today(),note:note.trim(),category,cost,payer}]})
    setAmount(''); setNote('')
  }
  return <section className="road-panel"><h2>Расходы группы</h2>
    <table><thead><tr><th>Категория</th><th>План</th><th>Потрачено</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.label}><td>{row.label}</td><td>{rub(row.plan)}</td><td>{rub(row.actual)}</td></tr>)}
      <tr><th>Итого</th><th>{rub(plan)}</th><th>{rub(total)}</th></tr>
    </tbody></table>
    {!!p.budget && <p>{total>p.budget ? 'Сверх бюджета' : 'Осталось'} · {rub(Math.abs(p.budget-total))}</p>}
    <form className="road-form" onSubmit={submit}>
      <label>Статья<select value={category} onChange={e => setCategory(e.target.value as Category)}>
        {Object.entries(categories).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Сумма, ₽<input type="number" required min=".01" step=".01" max="1000000000" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}/></label>
      <label>Кто платил<select value={payer} onChange={e => setPayer(+e.target.value)}>
        {shares.map((s,i) => <option value={i} key={i}>{s.name}</option>)}</select></label>
      <label>Описание<input maxLength={160} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <button type="submit" disabled={p.expenses.length>=1000}>Записать расход</button>
    </form>
    <h3>Делим поровну</h3><small>Имена и расчёт видны только вам. Переименуйте участников по составу своей группы.</small>
    <div className="road-buttons">
      <button disabled={p.people.length>=500} onClick={()=>change({ people:[...p.people,'Участник '+(p.people.length+1)] })}>Добавить участника</button>
      {p.people.length>1 && <button disabled={p.expenses.some(e=>e.payer===p.people.length-1)}
        onClick={()=>{setPayer(0);change({people:p.people.slice(0,-1)})}}>Убрать последнего</button>}
    </div>
    {shares.map((s,i) => <div className="road-row" key={i}>
      <label><input aria-label={'Участник '+(i+1)} maxLength={60} value={p.people[i]} onChange={e => change({people:p.people.map((a,j)=> i===j ? e.target.value : a)})}/>
        <small>Внесено {rub(s.paid/100)} · Доля {rub(s.share/100)}</small></label>
      <strong>{s.balance===0 ? 'Расчёт закрыт' : (s.balance>0 ? 'Получить ' : 'Внести ') + rub(Math.abs(s.balance)/100)}</strong>
    </div>)}
    {!!p.expenses.length && <h3>История</h3>}
    {[...p.expenses].reverse().map(e => <div className="road-row" key={e.id}>
      <div>{categories[e.category]} · {rub(e.cost/100)}<small>{e.date_paid} · {shares[e.payer].name} {e.note}</small></div>
      <button aria-label="Удалить расход" onClick={() => { if(confirm('Удалить расход?')) change({ expenses:p.expenses.filter(a=>a.id!==e.id) }) }}><Trash2 size={16}/></button>
    </div>)}
  </section>
}
