import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Bell, Flag, Pencil, X } from 'lucide-react'
import type { Attraction } from './tourismApi'
import { api, fields, login, NeedLogin, type Feedback, type Field } from './notifications'
import './notifications.css'

export function NoticeBell() {
  const [count,setCount] = useState(0)
  useEffect(()=>{
    const ctrl = new AbortController()
    function refresh() {
      if (!document.hidden) api<{unread:number}>('/notifications/count','GET',undefined,ctrl.signal)
        .then(r=>setCount(r.unread)).catch(()=>{if (!ctrl.signal.aborted) setCount(0)})
    }
    refresh()
    const timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('pageshow',refresh)
    return ()=>{ ctrl.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange',refresh); window.removeEventListener('pageshow',refresh) }
  },[])
  return <a className="notice-bell" href="/notifications" title="Уведомления" aria-label={'Уведомления · непрочитанных '+count}>
    <Bell size={19}/>{count>0 && <strong>{count>99?'99+':count}</strong>}</a>
}

type Props = { kind:'correction'; place:Attraction } | { kind:'story'|'review'; target:number }
export function FeedbackButton(props:Props) {
  const [open,setOpen] = useState(false)
  const [sent,setSent] = useState(false)
  const correction = props.kind==='correction'
  return <>{sent ? <a className="feedback-trigger" href="/notifications?tab=mine">Отправлено · Мои обращения ↗</a> :
    <button className="feedback-trigger" type="button" onClick={()=>setOpen(true)}>
      {correction ? <><Pencil size={14}/>Предложить исправление</> : <><Flag size={14}/>Пожаловаться</>}</button>}
    {open && <FeedbackForm data={props} close={(done)=>{setOpen(false);setSent(done)}}/>}</>
}

function FeedbackForm({ data,close }:{data:Props;close:(done:boolean)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [field,setField]=useState<Field>('address')
  const [reason,setReason]=useState('')
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const [problem,setProblem]=useState<Error>()
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const place=data.kind==='correction' ? data.place : null
  const current=place && (field==='coordinates' ? place.latitude!=null && place.longitude!=null ?
    place.latitude+', '+place.longitude : '' : place[field])
  async function submit(e:FormEvent) {
    e.preventDefault();setProblem(undefined);setBusy(true)
    try {
      await api<Feedback>('/feedback','POST',{kind:data.kind,reason:reason.trim(),...(data.kind==='correction' ?
        {target:data.place.id,field,proposed:value.trim()} : {target:data.target})})
      close(true)
    } catch(err){ setProblem(err as Error) }
    finally{setBusy(false)}
  }
  return <dialog ref={dialog} className="feedback-modal" aria-label={place?'Исправление карточки':'Жалоба'}
    onCancel={e=>{e.preventDefault();if(!busy)close(false)}}>
    <form onSubmit={submit}>
      <div className="notice-row"><span className="section-label">ОБРАТНАЯ СВЯЗЬ</span>
        <button type="button" aria-label="Закрыть" disabled={busy} onClick={()=>close(false)}><X size={19}/></button></div>
      <h2>{place ? place.name : data.kind==='review'?'Жалоба на отзыв':'Жалоба на рассказ'}</h2>
      {place && <>
        <label>Что исправить<select value={field} onChange={e=>{setField(e.target.value as Field);setValue('')}}>
          {Object.entries(fields).map(([id,[text]])=><option key={id} value={id}>{text}</option>)}</select></label>
        <small>Сейчас в карточке</small><div className="feedback-old">{current || 'Нет данных'}</div>
        <label>{field==='coordinates'?'Широта, долгота':'Новое значение'}<textarea rows={3} required maxLength={fields[field][1]}
          placeholder={field==='coordinates'?'54.735, 55.958':undefined} value={value} onChange={e=>setValue(e.target.value)}/></label>
      </>}
      <label>{place?'Обоснование и источник':'Причина жалобы'}<textarea rows={4} required minLength={3} maxLength={1000}
        value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <small>Заявку проверит модератор. Ответ появится в разделе «Мои обращения».</small>
      {problem && <div role="alert">{problem.message} {problem instanceof NeedLogin && <a className="inline-link" href={login()}>Войти ↗</a>}</div>}
      <button type="submit" className="button-primary" disabled={busy || reason.trim().length<3 || (!!place && !value.trim())}>
        {busy?'Отправляем…':'Отправить на проверку'}</button>
    </form>
  </dialog>
}
