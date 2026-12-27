import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, BookOpen, Check, CheckCheck, RefreshCw, Route, ShieldCheck, UserPlus } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { ReviewPhotos } from './PhotoEditor'
import { api, categories, fields, kinds, login, NeedLogin, statuses, type Category, type Feedback, type Inbox, type Notice } from './notifications'
import './trips.css'
import './notifications.css'

const icons = { follows:UserPlus, journeys:Route, stories:BookOpen, moderation:ShieldCheck }
const tab = new URLSearchParams(location.search).get('tab') ?? 'inbox'
const time = (value:string) => new Date(value).toLocaleString('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
const options = (labels:Record<string,string>) => Object.entries(labels).map(([value,label])=><option value={value} key={value}>{label}</option>)

function Ticket({item,resolve}:{item:Feedback;resolve?:(status:string,note:string)=>void}) {
  const [note,setNote]=useState('')
  const pending=item.status==='pending'
  const report=item.kind!=='correction'
  return <article className="trip-panel notice-ticket">
    <div className="notice-row"><small>№{item.id} · {time(item.created_at)}</small><span className="notice-status">{statuses[item.status]}</span></div>
    <h2>{kinds[item.kind]}</h2>
    {item.current ? <a className="inline-link" href={'/places/'+encodeURIComponent(item.current.slug)}>{item.place} ↗</a> : <strong>{item.place}</strong>}
    {item.field && <p>{fields[item.field][0]}</p>}
    {item.current && <div className="notice-original">
      <small>{report?'Материал':'Текущее значение'}</small><p>{item.current.value || 'Не заполнено'}</p>
      {!!item.current.photos.length && <ReviewPhotos photos={item.current.photos}/>}
    </div>}
    {item.proposed && <div className="notice-proposed"><small>Предложение</small><p>{item.proposed}</p></div>}
    <small>{report?'Причина жалобы':'Обоснование'}</small><p>{item.reason}</p>
    {item.resolved_at && <small>Решение от {time(item.resolved_at)}</small>}
    {item.note && <p>{item.note}</p>}
    {resolve && (pending || item.kind==='story' && item.status==='approved') && <>
      {item.stale && <p role="alert">Материал изменился или больше недоступен. Применить решение к прежней версии нельзя.</p>}
      <label className="trip-field">Ответ заявителю<textarea value={note} maxLength={500} rows={2} onChange={e=>setNote(e.target.value)}/></label>
      <div className="notice-row">
        {pending ? <>
          <button className="button-primary" disabled={item.stale} onClick={()=>{
            if (confirm(report?'Скрыть материал и уведомить автора?':'Внести предложенное изменение в опубликованную карточку?')) resolve('approved',note)
          }}>{report?'Скрыть материал':'Применить исправление'}</button>
          <button onClick={()=>resolve('rejected',note)}>Отклонить</button>
        </> : <button disabled={item.stale} onClick={()=>{ if(confirm('Вернуть рассказ в публичную ленту?')) resolve('restored',note) }}>Восстановить рассказ</button>}
      </div>
    </>}
  </article>
}

type Queue = {items:Feedback[]; more:boolean}

function Tickets({admin}:{admin:boolean}) {
  const [kind,setKind]=useState('')
  const [status,setStatus]=useState('pending')
  const [rows,setRows]=useState<Queue>()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [reload,setReload]=useState(0)
  const path='/admin/feedback?status='+status+(kind?'&kind='+kind:'')
  useEffect(()=>{
    const ctrl=new AbortController()
    const task=admin ? api<Queue>(path,'GET',undefined,ctrl.signal) :
      api<Feedback[]>('/feedback','GET',undefined,ctrl.signal).then(items=>({items,more:false}))
    task.then(data=>{ if(!ctrl.signal.aborted){ setRows(data);setError('') } })
      .catch(e=>{ if(!ctrl.signal.aborted)setError(e.message) })
    return ()=>ctrl.abort()
  },[admin,path,reload])
  function refresh() {
    setRows(undefined); setMessage(''); setError(''); setReload(n=>n+1)
  }
  async function review(id:number,decision:string,note:string) {
    setBusy(true);setError('');setMessage('')
    try {
      await api('/admin/feedback/'+id,'PATCH',{status:decision,note})
      setMessage('Обращение №'+id+' обработано.')
      setRows(undefined);setReload(n=>n+1)
    } catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  async function more() {
    if(!rows?.items.length)return
    setBusy(true)
    try {
      const next=await api<Queue>(path+'&before='+rows.items.at(-1)!.id)
      setRows({items:[...rows.items,...next.items],more:next.more}); setError('')
    } catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <div className="notice-stack" inert={busy}>
    <div className="notice-row">
      {admin ? <>
        <select aria-label="Тип обращения" value={kind} onChange={e=>{setKind(e.target.value);refresh()}}><option value="">Все обращения</option>{options(kinds)}</select>
        <select aria-label="Статус обращения" value={status} onChange={e=>{setStatus(e.target.value);refresh()}}>{options(statuses)}</select>
      </> : <p>Исправления карточек, жалобы и ответы модераторов</p>}
      <button onClick={refresh}><RefreshCw size={15}/>Обновить</button>
    </div>
    {message && <div role="status">{message}</div>}
    {error && <p role="alert">{error}</p>}
    {!rows ? !error && <p>Загружаем обращения…</p> : !rows.items.length ? <section className="trip-panel"><h2>{admin?'В этом разделе нет обращений':'Вы ещё не отправляли обращений'}</h2>
      {!admin && <p>Заметили неточность? Выберите «Предложить исправление» в карточке места.</p>}</section> :
      rows.items.map(item=><Ticket key={item.id} item={item} resolve={admin?(s,n)=>review(item.id,s,n):undefined}/>)}
    {rows?.more && <button onClick={more}>Ещё обращения</button>}
  </div>
}

function Message({item,read}:{item:Notice;read:(open:boolean)=>void}) {
  const Icon=icons[item.category]
  return <article className="trip-panel notice-item" data-new={!item.seen}>
    <span className="notice-icon"><Icon size={20}/></span>
    <div><small>{categories[item.category]} · {time(item.created_at)}</small>
      <p>{item.message}</p>
      <div className="notice-row">
        <a className="inline-link" href={item.link} onClick={e=>{
          if(!item.seen && !e.metaKey && !e.ctrlKey){ e.preventDefault(); read(true) }
        }}>Открыть ↗</a>
        {!item.seen && <button onClick={()=>read(false)}><Check size={16}/>Прочитано</button>}
      </div>
    </div>
  </article>
}

export default function NotificationsPage() {
  const [data,setData]=useState<Inbox>()
  const [unread,setUnread]=useState(false)
  const [error,setError]=useState<Error>()
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const path='/notifications?unread='+unread
  useEffect(()=>{
    const ctrl=new AbortController()
    api<Inbox>(path,'GET',undefined,ctrl.signal).then(d=>{ if(!ctrl.signal.aborted) {setData(d);setError(undefined)} })
      .catch(e=>{ if(!ctrl.signal.aborted)setError(e) })
    return ()=>ctrl.abort()
  },[path])
  async function run(task:()=>Promise<void>) {
    setBusy(true);setError(undefined);setNotice('')
    try { await task() } catch(e){setError(e as Error)}
    finally {setBusy(false)}
  }
  async function read(item?:Notice,open=false) {
    if(!data?.items.length)return
    await api(item ? '/notifications/'+item.id+'/read' : '/notifications/read?through='+data.items[0].id,'PATCH')
    if(open && item){ location.assign(item.link);return }
    if(!item || unread) setData(await api<Inbox>(path))
    else setData({...data,unread:Math.max(0,data.unread-1),items:data.items.map(n=>n.id===item.id?{...n,seen:true}:n)})
  }
  async function configure(k:Category) {
    if(!data)return
    const value=!data.settings[k]
    await api('/notifications/settings','PATCH',{[k]:value})
    setData({...data,settings:{...data.settings,[k]:value}})
    setNotice('Настройки сохранены.')
  }
  const tabs=[['inbox','Уведомления'],['mine','Мои обращения'],['settings','Настройки']]
  if(data?.admin) tabs.push(['admin','Модерация'])
  const current=tabs.find(([k])=>k===tab) ?? tabs[0]
  return <main className="trip-page notice-page">
    <header className="place-page-header"><a className="inline-link" href={tab==='admin'?'/admin':'/account'}><ArrowLeft size={16}/>{tab==='admin'?'Админка':'Мой кабинет'}</a>
      <div className="header-tools"><a className="inline-link" href="/">На сайт</a><ThemeToggle /></div></header>
    <div className="trip-body">
      <div className="trip-title"><div><span className="section-label">БАШГИД НА СВЯЗИ</span>
        <h1>{current[1]}</h1></div>
        {data && <span className="notice-status"><Bell size={17}/>Непрочитанных · {data.unread}</span>}</div>
      <nav className="notice-nav">{tabs.map(([k,label])=><a key={k} href={'/notifications?tab='+k} aria-current={current[0]===k?'page':undefined}>{label}</a>)}</nav>
      {error && <p role="alert">{error.message} {error instanceof NeedLogin ? <a className="inline-link" href={login()}>Войти ↗</a> :
        <a className="inline-link" href={location.href}>Повторить ↗</a>}</p>}
      {!data ? !error && <p>Открываем уведомления…</p> :
        tab==='admin' && !data.admin ? <p>Нужны права администратора.</p> :
        tab==='admin'||tab==='mine' ? <Tickets admin={tab==='admin'}/> :
        tab==='settings' ? <section className="trip-panel notice-prefs" inert={busy}><h2>Что показывать в БашГиде</h2>
          <p>Отключение категории влияет только на будущие уведомления. Решения по заявкам остаются в «Моих обращениях».</p>
          {(Object.keys(categories) as Category[]).map(k=><label key={k}>{categories[k]}
            <input type="checkbox" role="switch" checked={data.settings[k]} onChange={()=>run(()=>configure(k))}/></label>)}
          <p role="status">{notice}</p></section> :
        <div className="notice-stack" inert={busy}>
          <div className="notice-row">
            <label><input type="checkbox" checked={unread} onChange={e=>{setData(undefined);setUnread(e.target.checked)}}/> Только непрочитанные</label>
            <button disabled={!data.unread} onClick={()=>run(()=>read())}><CheckCheck size={16}/>Прочитать все</button>
            <button onClick={()=>run(async()=>setData(await api<Inbox>(path)))}><RefreshCw size={15}/>Обновить</button>
          </div>
          {!data.items.length && <section className="trip-panel notice-empty"><Bell size={30}/><h2>{unread?'Всё прочитано':'Уведомлений пока нет'}</h2>
            <p>Здесь появятся новости подписок, совместных путешествий и ответы модераторов.</p>
            <a className="inline-link" href="/community?tab=people">Найти путешественников ↗</a></section>}
          {data.items.map(item=><Message item={item} key={item.id} read={open=>run(()=>read(item,open))}/>)}
          {data.more && <button onClick={()=>run(async()=>{
            const next=await api<Inbox>(path+'&before='+data.items.at(-1)!.id)
            setData({...next,items:[...data.items,...next.items]})
          })}>Показать ещё</button>}
        </div>}
    </div>
  </main>
}
