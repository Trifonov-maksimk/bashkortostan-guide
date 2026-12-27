import { TOURISM_API } from './tourismApi'
import type { Progress, Track } from './road'
import type { Directions } from './trips'

export type LocalRun = {
  key: string; uid: number; id: number; state: Progress; revision: number
  mutation: string; dirty: boolean; stamp: string; track: Track
  roads: (Directions | null)[]
}
export type Remote = { uid: number; state: Progress | null; revision: number; mutation: string | null }

export const runUrl = (key: string) => '/pocket.html?run=' + encodeURIComponent(key)

async function store<T>(task: (s: IDBObjectStore, done: (val: T) => void) => void): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('bashgid-runs', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('runs', { keyPath: 'key' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise<T>((resolve,reject) => {
      const tx = db.transaction('runs', 'readwrite')
      let value: T
      tx.onabort = () => reject(new Error(tx.error ? 'Не удалось сохранить на устройстве. Проверьте свободное место.' :
        'Поездка изменена в соседней вкладке. Обновите страницу.'))
      tx.oncomplete = () => resolve(value)
      task(tx.objectStore('runs'), v => { value = v })
    })
  } finally { db.close() }
}
export const readRun = (key: string) => store<LocalRun | undefined>((s, done) => {
  const r = s.get(key)
  r.onsuccess = () => done(r.result)
})
export const listRuns = () => store<LocalRun[]>((s, done) => {
  const r = s.getAll()
  r.onsuccess = () => done(r.result)
})
export function persist(item: LocalRun, previous?: string, remove = false) {
  return store<void>(s => {
    const r = s.get(item.key)
    r.onsuccess = () => {
      if (r.result?.stamp !== previous) s.transaction.abort()
      else if (remove) s.delete(item.key)
      else s.put(item)
    }
  })
}

export async function cloud(id: number, run?: LocalRun): Promise<Remote> {
  const res = await fetch(TOURISM_API + '/journeys/' + id + '/progress', {
    credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000),
    method: run ? 'PATCH' : 'GET',
    headers: run ? { 'Content-Type': 'application/json' } : undefined,
    body: run ? JSON.stringify({ uid: run.uid, revision: run.revision, mutation: run.mutation, state: run.state }) : undefined,
  })
  if (!res.ok) {
    const info = await res.json().catch(() => null)
    if (res.status === 401 || res.status === 403) throw new Error('Войдите в аккаунт, с которого начали поездку.')
    throw new Error(typeof info?.detail === 'string' ? info.detail : 'Не удалось синхронизировать поездку.')
  }
  return res.json()
}
