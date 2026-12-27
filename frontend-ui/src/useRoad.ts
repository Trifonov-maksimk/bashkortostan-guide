import { useCallback, useEffect, useRef, useState } from 'react'
import { cloud, persist, type LocalRun, type Remote } from './roadStore'
import type { Change, Track } from './road'

// Serialize device writes. A stale tab must never replace newer offline work.
export function useRoad(initial: LocalRun) {
  const [item,setItem] = useState(initial)
  const current = useRef(initial)
  const queue = useRef(Promise.resolve())
  const [saving,setSaving] = useState(false)
  const [failure,setFailure] = useState('')
  const broken = useRef(false)
  const [notice,setNotice] = useState('')
  const [conflict,setConflict] = useState<Remote>()
  const [verified,setVerified] = useState(false)
  const syncing = useRef(false)
  const [syncingUI,setSyncing] = useState(false)
  const [online,setOnline] = useState(navigator.onLine)

  const write = useCallback((patch: Partial<LocalRun>) => {
    const before = current.current
    const next = { ...before, ...patch, stamp: crypto.randomUUID() }
    current.current = next
    setItem(next); setSaving(true)
    queue.current = queue.current.then(async () => {
      if (broken.current) return
      await persist(next, before.stamp)
      if (current.current === next) setSaving(false)
    }).catch(e => {
      broken.current = true
      setSaving(false); setFailure(e.message)
    })
  }, [])
  const change: Change = patch => write({ state: { ...current.current.state, ...patch }, dirty: true, mutation: crypto.randomUUID() })
  const track = useCallback((update: (prev: Track) => Track) => {
    const prev = current.current.track
    const next = update(prev)
    if (next !== prev && !broken.current) write({ track: next })
  }, [write])

  const sync = useCallback(async () => {
    if (syncing.current || broken.current || !navigator.onLine) return
    syncing.current = true; setSyncing(true); setNotice('')
    try {
      await queue.current
      if (broken.current) return
      const remote = await cloud(initial.id)
      const local = current.current
      if (remote.uid !== local.uid) throw new Error('Войдите в аккаунт, с которого начато путешествие.')
      setVerified(true)
      if (remote.mutation === local.mutation) {
        if (local.dirty) write({ revision: remote.revision, dirty: false })
      } else if (remote.revision !== local.revision) {
        if (!remote.state) throw new Error('Серверная запись недоступна.')
        if (local.dirty) setConflict(remote)
        else write({ revision: remote.revision, state: remote.state, mutation: remote.mutation! })
      } else if (local.dirty) {
        const saved = await cloud(local.id, local)
        write({ revision: saved.revision, dirty: current.current.mutation !== local.mutation })
      }
    } catch (e) {
      setVerified(false)
      setNotice(e instanceof TypeError ? 'Сервис недоступен. Изменения остаются на устройстве.' : (e as Error).message)
    } finally { syncing.current = false; setSyncing(false) }
  }, [initial.id, write])

  useEffect(() => {
    const refresh = () => { setOnline(navigator.onLine); if (!navigator.onLine) setVerified(false) }
    window.addEventListener('online',refresh); window.addEventListener('offline',refresh)
    return () => { window.removeEventListener('online',refresh); window.removeEventListener('offline',refresh) }
  }, [])
  useEffect(() => {
    if (!online || conflict) return
    const timer = window.setTimeout(sync, 450)
    const retry = window.setInterval(() => { if (current.current.dirty) void sync() }, 45000)
    return () => { clearTimeout(timer); clearInterval(retry) }
  }, [online, item.mutation, conflict, sync])
  useEffect(() => {
    if (!saving && !failure) return
    const guard = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [saving, failure])
  function resolve(useLocal: boolean) {
    if (!conflict?.state || !confirm('Заменить вторую версию? Записи личного дневника сохранятся.')) return
    if (useLocal) write({ revision: conflict.revision, mutation: crypto.randomUUID(), dirty: true })
    else write({ revision: conflict.revision, state: conflict.state, mutation: conflict.mutation!, dirty: false })
    setConflict(undefined)
  }
  const status = saving ? 'Сохраняем…' : syncingUI ? 'Сверяем…' : !online ? 'Без сети · на устройстве' :
    item.dirty || !verified ? 'На устройстве' : 'Синхронизировано'
  return { item, online, verified, failure, status, notice, conflict, resolve, sync, change, track }
}
