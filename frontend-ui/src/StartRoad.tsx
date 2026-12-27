import { useState } from 'react'
import { Navigation } from 'lucide-react'
import { prepareViewer } from './pocketStore'
import { request } from './journeyService'
import { achievements } from './passport'
import { travelRequest, today, type Travel } from './traveler'
import { routesFor, type Catalog, type SavedJourney, type Summary } from './journeys'
import { cloud, readRun, runUrl, persist, type LocalRun } from './roadStore'
import type { Progress, RoadStop } from './road'

type Props = { saved: SavedJourney; summary: Summary; catalog: Catalog }

export function StartRoad({ saved, summary, catalog }: Props) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function start() {
    setBusy(true); setError('')
    try {
      const id = saved.id
      const remote = await cloud(id)
      const key = remote.uid + '-' + id
      const local = await readRun(key)
      if (!local) {
        if (!confirm('Сохранить личную программу и расходы в этом браузере? Они доступны в загрузках даже после выхода из аккаунта. Общий план не изменится.')) return
        const plan = saved.plan
        const stops: RoadStop[] = routesFor(plan, catalog).flatMap((day,d) => day.stops.map(({ stop, visit, place, event },i) => ({
          id: d + '-' + i, day: d, status: 'planned', name: visit.name, minutes: stop.minutes,
          point: visit.point, place: event?.status === 'cancelled' ? null : place?.id ?? null,
          region: place?.region_id ?? null, visited: null, diary: false,
        })))
        const passport = !remote.state ? await travelRequest<Travel>('?passport=true') : undefined
        const members = !remote.state && saved.role === 'owner'
          ? await request<{alias:string | null}[]>('/' + id + '/members') : []
        const aliases = members.flatMap(m => m.alias ? [m.alias] : [])
        const state: Progress = remote.state ?? {
          plan_revision: saved.revision, name: plan.name, mode: plan.mode, started: today(), finished: null, paused: false,
          day: 0, days: plan.days.length, stops, people: Array.from({length: plan.people},(_,i) =>
            i ? aliases[i-1] ?? 'Участник ' + (i+1) : 'Я'),
          expenses: [], amounts: summary.amounts, budget: plan.budget,
          badges: passport ? achievements(passport).filter(a => a.earned).map(a => a.title) : [],
        }
        const record: LocalRun = {
          key, id, uid: remote.uid, revision: remote.revision, mutation: remote.mutation ?? crypto.randomUUID(),
          state, dirty: !remote.state, track: [], stamp: crypto.randomUUID(),
          roads: state.plan_revision === saved.revision ? summary.days.map(d => d.result ?? null) : [],
        }
        await persist(record)
      }
      await prepareViewer().catch(() => {
        if (!confirm('Не удалось подготовить повторный запуск без сети. Продолжить онлайн?')) throw new Error('Проверьте доступность офлайн-режима.')
      })
      location.assign(runUrl(key))
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="journey-actions">
    <button className="button-primary" disabled={busy || summary.pending} onClick={start}>
      <Navigation size={17} />{busy ? 'Открываем…' : 'Начать или продолжить путешествие'}</button>
    <a className="inline-link" href="/pocket.html">Поездки на устройстве ↗</a>
    {error && <p role="alert">{error}</p>}
  </div>
}
