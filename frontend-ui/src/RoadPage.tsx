import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Pause, Play, RefreshCw } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { VisitEditor } from './TravelActions'
import { today, travelRequest, type Travel, type Visit } from './traveler'
import { achievements } from './passport'
import { TripMap } from './TripMap'
import { distance, duration } from './trips'
import { rub } from './journeys'
import { cloud, readRun, type LocalRun } from './roadStore'
import { finish, ledger, markStop, summary, trackLength, type RoadStop } from './road'
import { downloadReport, postcard } from './roadReport'
import { useRoad } from './useRoad'
import { Expenses, Nearby, Program } from './RoadTools'
import { RoadNavigation } from './RoadNavigation'
import { useGps } from './useGps'
import './road.css'

function Results({ item, badges, photos }: { item: LocalRun; badges: string[]; photos?: number }) {
  const [error,setError] = useState('')
  const p = item.state
  const { done, places, regions, skipped, days } = summary(p)
  const length = trackLength(item.track)
  return <section className="road-panel">
    <span className="eyebrow">{p.started} — {p.finished}</span><h2>Путешествие завершено!</h2>
    <p>Дней с посещениями · {days} · Посещено остановок · {done.length} · Пропущено · {skipped}</p>
    <div className="road-metrics"><div>Мест в каталоге<strong>{places}</strong></div>
      <div>Территорий<strong>{regions}</strong></div><div>Расходы<strong>{rub(ledger(p).total)}</strong></div>
      <div>По треку GPS<strong>{length ? distance(length) : 'Нет трека'}</strong></div></div>
    <TripMap visits={done} result={null} offline={!navigator.onLine} track={item.track} fitTrack={!!length}/>
    <small>Метки посещений и записанные на устройстве отрезки GPS. Без сигнала расстояние не учитывается.</small>
    {photos != null && <p>Фотографий в записях дневника · {photos}</p>}
    {!!badges.length && <p>Новые достижения в паспорте с начала поездки · {badges.join(', ')}</p>}
    <div className="road-buttons">
      <button onClick={() => {
        const a = document.createElement('a')
        a.href=postcard(item); a.download='bashgid-memory.png'; a.click()
      }}>Памятная карточка PNG</button>
      <button onClick={() => downloadReport(item,photos,badges).catch(()=>setError('Не удалось создать PDF. Откройте поездку при наличии сети.'))}>Скачать отчёт PDF</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {done.map(s => <div className="road-row" key={s.id}><strong>{s.name}</strong><small>{s.visited}</small></div>)}
  </section>
}

function JourneyRun({ initial }: { initial: LocalRun }) {
  const { item, change, track, online, status, notice, verified, conflict, resolve, sync, failure } = useRoad(initial)
  const p = item.state
  const [tab,setTab] = useState('Маршрут')
  const [diary,setDiary] = useState(true)
  const [entry,setEntry] = useState<Visit>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [visits,setVisits] = useState<Visit[]>()
  const [badges,setBadges] = useState<string[]>([])
  const [refresh,setRefresh] = useState(0)
  const gps = useGps(track,!p.paused && !p.finished && !failure)
  const pending = p.stops.filter(s => s.day === p.day && s.status === 'planned')
  const next = pending[0]
  const synced = verified && !item.dirty && online
  const {done,skipped} = summary(p)
  const count = done.length + skipped
  const percent = p.finished ? 100 : Math.round(100*count/Math.max(p.stops.length,1))
  const tabs = p.finished ? ['Итоги','Расходы','Дневник'] : ['Маршрут','Рядом','Расходы','Дневник']
  const active = tabs.includes(tab) ? tab : tabs[0]
  const recorded = done.filter(s => s.place && s.diary)
  useEffect(() => {
    if (!synced) return
    const ctrl = new AbortController()
    const signal = ctrl.signal
    Promise.all([travelRequest<Visit[]>('/visits',{signal}),travelRequest<Travel>('?passport=true',{signal})])
      .then(([entries,data]) => {
        if (signal.aborted) return
        setVisits(entries)
        setBadges(achievements(data).filter(b=>b.earned && !p.badges.includes(b.title)).map(b=>b.title))
      }).catch(() => { if (!signal.aborted) setError('Дневник недоступен. Проверьте вход в аккаунт.') })
    return () => ctrl.abort()
  }, [synced,item.revision,p.badges,refresh])
  const entries = visits?.filter(v => recorded.some(s => s.place===v.attraction_id && s.visited===v.visited_on))
  function edit(stop: RoadStop) {
    if (!synced) { setError('Для работы с фото дождитесь синхронизации с аккаунтом.'); return }
    const visit = entries?.find(v=>v.attraction_id===stop.place && v.visited_on===stop.visited)
    if (!visit) { setError('Запись не найдена. Проверьте личный дневник.'); setRefresh(n=>n+1); return }
    setError(''); setEntry(visit)
  }
  function complete() {
    const rest = p.stops.length-count
    if (!confirm(rest ? 'Завершить поездку? Неотмеченные остановки ('+rest+') будут пропущены.' : 'Завершить поездку и остановить запись GPS?')) return
    gps.stop(); change(finish(p,today())); setTab('Итоги'); window.scrollTo(0,0)
  }
  return <>
    <header><a href="/pocket.html"><ArrowLeft size={16}/> Загрузки</a>
      <a href={'/journeys/'+item.id}>Исходный план ↗</a><ThemeToggle /></header>
    <main className="road">
      <div className="road-row"><span className="eyebrow">БашГид в пути</span>
        <button className="road-sync" disabled={!online || !!conflict} onClick={sync}><RefreshCw size={14}/>{status}</button></div>
      <h1>{p.name}</h1>
      {failure && <p role="alert">{failure} Изменения не сохранены.</p>}
      {notice && <p role="alert">{notice} <a href="/login">Войти ↗</a></p>}
      {conflict?.state && <section className="road-panel" role="alert"><h2>Поездка изменена на другом устройстве</h2>
        <p>Выберите версию для всех устройств. Трек останется в этом браузере.</p>
        <div className="road-buttons">{[p,conflict.state].map((v,i)=><button key={i} onClick={()=>resolve(i===0)}>
          {i?'Из аккаунта':'С этого устройства'} · Посещено {summary(v).done.length} · {rub(ledger(v).total)}</button>)}</div>
      </section>}
      <div inert={!!failure || !!conflict}>
        <div className="road-row"><strong>День {p.day+1} из {p.days}</strong><small>Отмечено · {count} из {p.stops.length} · {percent}%</small></div>
        <progress value={percent} max={100} aria-label="Прогресс поездки"/>
        <nav className="road-tabs">{tabs.map(k=><button key={k} aria-pressed={active===k} onClick={()=>{setTab(k); setError('')}}>{k}</button>)}</nav>
        {error && <p role="alert">{error}</p>}
        {active==='Итоги' && <Results item={item} badges={badges} photos={entries?.reduce((n,v)=>n+v.photos.length,0)}/>}
        {active==='Маршрут' && <>
          <div className="road-buttons">
            <select aria-label="День поездки" value={p.day} onChange={e=>change({day:Number(e.target.value)})}>
              {Array.from({length:p.days},(_,i)=><option key={i} value={i}>День {i+1}</option>)}</select>
            <button onClick={()=>{ gps.stop(); change({paused:!p.paused}) }}>{p.paused ? <><Play size={16}/>Продолжить</>:<><Pause size={16}/>Пауза</>}</button>
          </div>
          {p.paused ? <section className="road-panel"><h2>Путешествие на паузе</h2><p>GPS выключен. Вернитесь к программе, когда будете готовы.</p></section> : <>
            <RoadNavigation key={p.day} {...{item,online,gps,pending}}/>
            {next && <section className="road-panel road-confirm">
              {next.place && <label><input type="checkbox" checked={diary} onChange={e=>setDiary(e.target.checked)}/> Записать посещение в личный дневник и паспорт</label>}
              <div className="road-buttons">
                <button onClick={() => {
                  change({stops:markStop(p,next.id,'visited',today(),diary)})
                  if (diary && next.place) setTab('Дневник')
                }}><Check size={17}/>Я на месте</button>
                <button onClick={()=>change({stops:markStop(p,next.id,'skipped',today())})}>Пропустить</button>
              </div>
              <small>На остановках осталось · {duration(pending.reduce((n,s)=>n+s.minutes,0)*60)}</small>
            </section>}
            <Program {...{p,change,edit}}/>
          </>}
          <div className="road-buttons">
            {p.day+1<p.days && <button onClick={()=>{change({day:p.day+1,paused:false}); window.scrollTo(0,0)}}>Следующий день<ArrowRight size={16}/></button>}
            <button className="road-finish" onClick={complete}>Завершить путешествие</button>
          </div>
        </>}
        {active==='Расходы' && <Expenses {...{p,change}}/>}
        {active==='Рядом' && <Nearby {...{p,change,online}} origin={gps.fix} added={()=>setTab('Маршрут')}/>}
        {active==='Дневник' && <section className="road-panel"><h2>Личный дневник</h2>
          <p>{synced ? 'Добавляйте фотографии, впечатления и оценку. Записи видны только вам.' : 'Посещения отправятся при синхронизации. Для фото и заметок нужен вход и интернет.'}</p>
          {badges.map(title=><p key={title}>Новое достижение · {title}</p>)}
          {!recorded.length && <p>Отметьте посещение места из каталога с переносом в дневник.</p>}
          {recorded.map(s=><div className="road-row" key={s.id}>
            <div>{s.name}<small>{s.visited}</small></div>
            <button disabled={!synced || !entries} onClick={()=>edit(s)}>Фото и оценка</button>
          </div>)}
          <div className="road-buttons"><button onClick={()=>setTab(tabs[0])}>Вернуться · {tabs[0]}</button><a href="/account#diary">Весь дневник ↗</a></div>
        </section>}
      </div>
    </main>
    {entry && <VisitEditor fixedDate visit={entry} busy={busy} close={()=>setEntry(undefined)} save={async body=>{
      setBusy(true)
      try {
        if ((await cloud(item.id)).uid!==item.uid) throw new Error('Войдите в исходный аккаунт.')
        body.set('visited_on',entry.visited_on)
        await travelRequest('/visits/'+entry.id,{method:'PATCH',body})
        setRefresh(n=>n+1); setEntry(undefined)
      } finally { setBusy(false) }
    }}/>}
  </>
}

export default function RoadPage({runKey}:{runKey:string}) {
  const [item,setItem] = useState<LocalRun>()
  const [error,setError] = useState('')
  useEffect(()=>{
    readRun(runKey).then(row=>row ? setItem(row) : setError('Поездка отсутствует на этом устройстве.'))
      .catch(()=>setError('Не удалось открыть хранилище поездок.'))
  },[runKey])
  return item ? <JourneyRun initial={item}/> : <main>{error || 'Открываем поездку…'} <a href="/pocket.html">Загрузки ↗</a></main>
}
