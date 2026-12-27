import { useEffect, useState } from 'react'
import { inRegion } from './planning'
import { addFix, type Fix, type Track } from './road'

export function useGps(track: (update: (prev: Track) => Track) => void, enabled: boolean) {
  const [fix,setFix] = useState<Fix>()
  const [message,setMessage] = useState('')
  const [active,setActive] = useState(false)
  const [follow,setFollow] = useState(true)
  const running = active && enabled
  useEffect(() => {
    if (!running) return
    let start = true, closed = false
    const watch = navigator.geolocation.watchPosition(position => {
      if (closed) return
      const { latitude, longitude, accuracy } = position.coords
      const here = { latitude, longitude, accuracy, time: position.timestamp }
      if (!inRegion(here)) { setFix(undefined); setMessage('Вы за пределами области расчёта дорог.'); return }
      setMessage(accuracy > 80 ? 'Низкая точность. Трек и подсказки приостановлены.' : '')
      setFix(here)
      track(prev => addFix(prev,here,start))
      if (accuracy <= 80) start = false
    }, error => {
      if (closed) return
      setFix(undefined)
      if (error.code === 1) { setActive(false); setMessage('Нет разрешения на геолокацию. Можно отмечать остановки вручную.') }
      else setMessage('Не удалось определить позицию. Ждём следующего сигнала.')
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 })
    return () => { closed = true; navigator.geolocation.clearWatch(watch) }
  }, [running,track])
  function toggle() {
    if (!navigator.geolocation) { setMessage('Геолокация доступна по HTTPS или на localhost.'); return }
    if (!running && !confirm('Включить GPS? Координаты передаются сервису дорог для расчёта пути. Запись трека остаётся в этом браузере и доступна в загрузках после выхода из аккаунта.')) return
    setMessage(''); setFix(undefined); setActive(!running)
  }
  return { fix: running ? fix : undefined, running, message, follow, setFollow, toggle,
    stop: () => { setActive(false); setFix(undefined); setMessage('') } }
}
