import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, Navigation } from 'lucide-react'
import type { useGps } from './useGps'
import { indexLine } from './facilities'
import { route } from './journeyService'
import { destinations } from './navigation'
import { TripMap } from './TripMap'
import { distance, duration, type Directions, type Point } from './trips'
import { arrived, metres, type Fix, type RoadStop } from './road'
import type { LocalRun } from './roadStore'


type Props = { item: LocalRun; online: boolean; gps: ReturnType<typeof useGps>; pending: RoadStop[] }

export function RoadNavigation({ item, online, gps, pending }: Props) {
  const { state: p } = item
  const { fix, follow } = gps
  const here = fix && fix.accuracy <= 80 ? fix : undefined
  const [anchor,setAnchor] = useState<Fix>()
  const [response,setResponse] = useState<{ key: string; result?: Directions; error?: string }>()
  const [retry,setRetry] = useState(0)
  const lastTime = useRef(0)
  const next = pending[0]
  const goal = next?.point
  const reached = here && goal && arrived(here,goal)
  const pinned = pending.filter(s => s.point).slice(0,15)
  const from = here && anchor && metres(here,anchor) < 2500 ? anchor : undefined
  const points: Point[] = from ? [{ latitude: from.latitude, longitude: from.longitude }] : []
  for (const stop of pinned) if (stop.point && (!points.length || metres(points.at(-1)!,stop.point) > 1)) points.push(stop.point)
  const key = points.length >= 2 ? JSON.stringify({ travel_mode: p.mode, points }) : ''
  const result = key && response?.key === key ? response.result : undefined
  const cached = item.roads[p.day]
  const line = result ?? cached
  const project = useMemo(() => line ? indexLine(line.route.geometry.coordinates) : null, [line])
  const deviation = here && project && !reached && project(here.longitude,here.latitude,Infinity).metres > Math.max(180,here.accuracy * 3)
  useEffect(() => {
    if (!here) return
    if (anchor && metres(here,anchor) < (deviation ? 150 : 250)) return
    const wait = from ? Math.max(0, lastTime.current + 20000 - Date.now()) : 0
    const t = window.setTimeout(() => { setAnchor(here); lastTime.current = Date.now() },wait)
    return () => clearTimeout(t)
  }, [here,anchor,deviation,from])
  useEffect(() => {
    if (!key || !online) return
    const ctrl = new AbortController()
    route(key,ctrl.signal).then(value => {
      if (!ctrl.signal.aborted) setResponse({ key, result: value })
    }).catch(e => { if (!ctrl.signal.aborted) setResponse({ key, error: e.message }) })
    return () => ctrl.abort()
  }, [key,online,retry])
  const leg = from && goal && metres(from,goal) > 1 && result?.route.legs[0]
  return <>
    <div className="road-map">
      <TripMap visits={from && key ? [{ name: 'Старт расчёта', point: from }, ...pinned] : pinned}
        offline={!online} result={result ?? (online && key ? null : cached ?? null)}
        current={fix} follow={follow} track={item.track} />
      <div className="road-buttons">
        <button onClick={gps.toggle} aria-pressed={gps.running}><LocateFixed size={17} />{gps.running ? 'Выключить GPS' : 'Включить GPS'}</button>
        {gps.running && <button aria-pressed={follow} onClick={() => gps.setFollow(!follow)}>Следовать</button>}
        {online && goal && <button onClick={() => { setAnchor(here); setRetry(retry+1) }}>Пересчитать</button>}
      </div>
      {gps.running && <small>{fix ? 'Точность GPS ±' + Math.round(fix.accuracy) + ' м' : 'Ищем сигнал GPS…'} · Оставьте страницу открытой для записи.</small>}
      {!online && <small>Без сети показываем схему исходного пути за день. Новые дороги рассчитаем после подключения.</small>}
      {gps.message && <small role="status">{gps.message}</small>}
      {deviation && <p className="road-warning">Вы отклонились от линии маршрута. Проверьте путь или пересчитайте дорогу.</p>}
      {key && response?.key === key && response.error && <small>{response.error}</small>}
    </div>
    <section className="road-panel road-next">
      {next ? <>
        <span className="eyebrow">{reached ? 'Вы рядом · подтвердите прибытие' : 'Следующая остановка'}</span>
        <h2>{next.name}</h2>
        {goal ? <>
          <strong>{leg ? distance(leg.distance) + ' · ' + duration(leg.duration) + ' по дороге' :
            here ? distance(metres(here,goal)) + ' по прямой' : 'Включите GPS для расчёта от вас'}</strong>
          {result && <small>По рассчитанным дорогам до конца участка · {distance(result.route.distance)} · {duration(result.route.duration)}</small>}
          <div className="road-links">{destinations([goal],p.mode).map(d =>
            <a key={d.id} href={d.url} target="_blank" rel="noreferrer"><Navigation size={14} />{d.label}</a>)}</div>
        </> : <p>Нет координат. Место можно отметить вручную.</p>}
        {pinned.length !== pending.length && <small>В расчёт включено точек с координатами · {pinned.length} из {pending.length}.</small>}
      </> : <h2>На этот день остановок больше нет</h2>}
    </section>
  </>
}
