import { useEffect, useRef, useState } from 'react'
import { Download, LocateFixed, Route } from 'lucide-react'
import { duration, tripRequest, type Directions, type Mode, type Stop, type Visit } from './trips'
import { gpx, inRegion } from './planning'

export function StartHere({ stops, full, onChange }: {
  stops: Stop[]; full: boolean; onChange: (stops: Stop[]) => void
}) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef(false)
  useEffect(() => () => { active.current = false }, [])
  const first = stops[0]
  const label = 'Моё местоположение'
  const replace = first && 'name' in first && first.source === 'geolocation'
  const locate = () => {
    if (!navigator.geolocation) {
      setMessage('Геолокация недоступна. Укажите старт на карте.')
      return
    }
    active.current = true
    setPending(true)
    setMessage('')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!active.current) return
      setPending(false)
      if (!inRegion(coords)) {
        setMessage('Вы за пределами карты маршрутов. Выберите старт в Башкортостане вручную.')
        return
      }
      const pin: Stop = { source: 'geolocation', name: replace ? first.name : label,
        latitude: +coords.latitude.toFixed(6), longitude: +coords.longitude.toFixed(6),
        visit_minutes: replace ? first.visit_minutes : 0 }
      onChange([pin, ...stops.slice(replace ? 1 : 0)])
    }, error => {
      if (!active.current) return
      setPending(false)
      setMessage(error.code === 1 ? 'Нет доступа к геопозиции. Разрешите доступ в браузере или укажите старт на карте.'
        : 'Не удалось определить координаты. Повторите попытку или укажите старт на карте.')
    }, { timeout: 10000, maximumAge: 30000, enableHighAccuracy: true })
  }
  return <div className="trip-tool">
    <button disabled={pending || (full && !replace)} onClick={locate}><LocateFixed size={16} />
      {pending ? 'Определяем координаты…' : replace ? 'Обновить мою позицию' : 'Старт от меня'}
    </button>
    <small role="status">{message || (full && !replace ? 'Освободите одну остановку для старта.'
      : 'Координаты старта попадут в расчёт, сохранённую поездку, ссылку и GPX.')}</small>
  </div>
}

type Suggestion = { order: number[]; duration: number }

export function Optimize({ visits, mode, seconds, apply }: {
  visits: Visit[]; mode: Mode; seconds: number; apply: (order: number[]) => void
}) {
  const [proposal, setProposal] = useState<Suggestion>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const check = async () => {
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setMessage('')
    try {
      const candidate = await tripRequest<Suggestion>('/directions/optimize', {
        method: 'POST', signal: controller.signal,
        body: JSON.stringify({ travel_mode: mode, points: visits.map(v => v.point) }),
      })
      if (candidate.duration < seconds && candidate.order.some((n, i) => n !== i)) setProposal(candidate)
      else setMessage('Более быстрого варианта не найдено. Порядок сохранён.')
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Не удалось сравнить маршруты.')
    } finally {
      if (!controller.signal.aborted) setPending(false)
    }
  }
  const saved = seconds - (proposal?.duration ?? seconds)
  return <div className="trip-tool" aria-live="polite">
    {proposal ? <>
      <strong>Экономия в пути · {saved < 60 ? 'меньше минуты' : duration(saved)}</strong>
      <small>{proposal.order.map(i => visits[i].name || 'Точка ' + (i + 1)).join(' → ')}</small>
      <div className="trip-row"><button onClick={() => apply(proposal.order)}>Применить порядок</button>
        <button onClick={() => setProposal(undefined)}>Отмена</button></div>
    </> : <>
      <button disabled={pending} onClick={check}><Route size={16} />{pending ? 'Сравниваем время…' : 'Оптимизировать порядок'}</button>
      <small>{message || 'Старт и финиш останутся на месте.'}</small>
    </>}
  </div>
}

export function ExportTrack({ name, visits, result }: { name: string; visits: Visit[]; result: Directions }) {
  const download = () => {
    const file = new Blob([gpx(name, visits, result)], { type: 'application/gpx+xml' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    const date = name.match(/\d{4}-\d{2}-\d{2}$/)?.[0]
    link.download = date ? 'bashgid-' + date + '.gpx' : 'bashgid.gpx'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return <button type="button" onClick={download}><Download size={16} />Скачать GPX</button>
}
