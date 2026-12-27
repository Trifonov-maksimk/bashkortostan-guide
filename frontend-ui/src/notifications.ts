import { TOURISM_API } from './tourismApi'

export const categories = {
  follows: 'Новые подписчики', stories: 'Рассказы в подписках',
  journeys: 'Совместные поездки', moderation: 'Решения модераторов',
}
export const fields = {
  address: ['Адрес',300], opening_hours: ['Режим работы',200], ticket_price: ['Цена билета',100],
  phone: ['Телефон',200], website_url: ['Сайт',1000], coordinates: ['Координаты',60],
  parking_info: ['Парковка',500], public_transport: ['Общественный транспорт',500],
  access_info: ['Как добраться',3000], description: ['Описание',5000],
} as const
export const kinds = { correction: 'Исправление карточки', story: 'Жалоба на рассказ', review: 'Жалоба на отзыв' }
export const statuses = { pending: 'На проверке', approved: 'Принято', rejected: 'Отклонено', restored: 'Рассказ восстановлен' }
export type Field = keyof typeof fields
export type Category = keyof typeof categories
export type Notice = { id:number; message:string; link:string; category:Category; seen:boolean; created_at:string }
export type Inbox = { unread:number; admin:boolean; more:boolean; settings:Record<Category,boolean>; items:Notice[] }
export type Feedback = {
  id:number; kind:keyof typeof kinds; status:keyof typeof statuses; place:string; field:Field | ''
  proposed:string; reason:string; note:string|null; created_at:string; resolved_at:string|null
  stale?:boolean; current?:{value:string; photos:string[]; slug:string}|null
}
export class NeedLogin extends Error {}
export const login = () => '/login?return=' + encodeURIComponent(location.pathname + location.search + location.hash)
export async function api<T>(path:string, method='GET', body?: unknown, signal?: AbortSignal):Promise<T> {
  const r = await fetch(TOURISM_API + path,{ method, credentials:'include', cache:'no-store',signal,
    body:JSON.stringify(body),headers:body ? {'Content-Type':'application/json'} : undefined })
  if (r.status===401) throw new NeedLogin('Войдите в аккаунт, чтобы продолжить.')
  if (!r.ok) {
    const problem=await r.json().catch(()=>null)
    throw new Error(typeof problem?.detail==='string' ? problem.detail : r.status===422 ?
      'Проверьте заполненные поля.' : 'Не удалось выполнить запрос. Попробуйте позже.')
  }
  return r.status===204 ? undefined as T : r.json()
}
