import type { Attraction } from './tourismApi'
import type { Directions, Mode, Visit } from './trips'
import type { Journey, Summary } from './journeys'

export type Snapshot = {
  key: string
  name: string
  saved: number
  url?: string
  bytes: number
} & (
  { kind: 'place'; place: Attraction; photo?: Blob }
  | { kind: 'route'; mode: Mode; visits: Visit[]; result: Directions }
  | { kind: 'journey'; plan: Journey; summary: Summary }
)

const storeName = 'downloads'

async function transact<T>(mode: IDBTransactionMode, operation: (items: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('bashgid-device', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      const request = operation(tx.objectStore(storeName))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export async function saveSnapshot(item: Snapshot) {
  item.bytes = new Blob([JSON.stringify(item)]).size + (item.kind === 'place' ? item.photo?.size ?? 0 : 0)
  await transact('readwrite', store => store.put(item))
}

export const listSnapshots = (): Promise<Snapshot[]> => transact('readonly', store => store.getAll())
export const eraseSnapshot = (key: string) => transact('readwrite', store => store.delete(key))
export const hasSnapshot = (key: string) => transact('readonly', store => store.count(key))

let installation: Promise<ServiceWorkerRegistration> | undefined
export async function prepareViewer() {
  if (!window.isSecureContext || !('serviceWorker' in navigator) || !('indexedDB' in window)) {
    throw new Error('Для загрузок откройте сайт по HTTPS в браузере с поддержкой офлайн-режима.')
  }
  installation ??= navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  let timeout: number | undefined
  try {
    await Promise.race([
      installation.then(() => navigator.serviceWorker.ready),
      new Promise<never>((_, reject) => { timeout = window.setTimeout(() => reject(new Error('Offline viewer timeout')), 15000) }),
    ])
  } catch (error) {
    installation = undefined
    throw error
  } finally { clearTimeout(timeout) }
}
