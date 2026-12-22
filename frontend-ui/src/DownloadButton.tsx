import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { getAttractionImage, type Attraction } from './tourismApi'
import { hasSnapshot, prepareViewer, saveSnapshot } from './pocketStore'
import type { Directions, Plan, Visit } from './trips'
import './download.css'

type Props = { place: Attraction } | { plan: Plan; visits: Visit[]; result: Directions; routeId?: number }

async function cover(place: Attraction) {
  const url = getAttractionImage(place)
  if (!url || new URL(url, location.href).origin !== location.origin) return
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) return
  const blob = await response.blob()
  if (blob.type.startsWith('image/') && blob.size <= 12 * 1024 * 1024) return blob
}

export function DownloadButton(props: Props) {
  const [localId] = useState(() => 'draft-' + Date.now())
  const key = 'place' in props ? 'place-' + props.place.id : props.routeId
    ? 'route-' + props.routeId + '-' + props.plan.travel_mode : localId
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let current = true
    hasSnapshot(key).then(count => { if (current) setSaved(count ? key : '') }).catch(() => {})
    return () => { current = false }
  }, [key])

  async function download() {
    setBusy(true)
    setMessage('')
    try {
      await prepareViewer()
      let missing = false
      if ('place' in props) {
        const { place } = props
        const photo = await cover(place).catch(() => undefined)
        missing = !!place.image_url && !photo
        await saveSnapshot({ key, kind: 'place', place, name: place.name, saved: Date.now(), bytes: 0,
          photo, url: '/places/' + place.slug })
      } else {
        const { visits, plan, result, routeId } = props
        const name = plan.name.trim() || visits.map(v => v.name).filter(Boolean).join(' → ').slice(0, 200) || 'Моя поездка'
        await saveSnapshot({ key, kind: 'route', visits, result, name, saved: Date.now(), bytes: 0,
          mode: plan.travel_mode, url: routeId ? '/routes/' + routeId : undefined })
      }
      setSaved(key)
      setMessage(missing ? 'Карточка сохранена без фото.' : 'Готово. Можно открыть без интернета.')
    } catch (e) {
      setMessage(e instanceof DOMException && e.name === 'QuotaExceededError' ? 'Мало памяти. Удалите старые загрузки.'
        : 'Не удалось сохранить. Проверьте подключение, HTTPS и доступ к хранилищу браузера.')
    } finally { setBusy(false) }
  }

  return <div className="pocket-save">
    <div><button type="button" onClick={download} disabled={busy}><Download size={16} />
      {busy ? 'Загружаем…' : saved === key ? 'Обновить загрузку' : 'Сохранить без сети'}
    </button><a href={'/pocket.html' + (saved === key ? '#' + key : '')}>Загрузки ↗</a></div>
    <small role="status">{message || ('place' in props ? 'Текст, координаты и доступная обложка на этом устройстве.'
      : 'Трек и остановки, включая старт, останутся в этом браузере после выхода из аккаунта.')}</small>
  </div>
}
