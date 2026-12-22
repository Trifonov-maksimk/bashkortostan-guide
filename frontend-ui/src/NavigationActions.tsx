import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Car, Copy, Footprints, Navigation, QrCode, Share2, X } from 'lucide-react'
import { USER_API, type Attraction } from './tourismApi'
import { destination } from './planning'
import { destinations, sharedTrip, type Destination, type NavigatorId } from './navigation'
import type { Mode, Plan, Point } from './trips'
import './navigation.css'

const QR = lazy(() => import('qrcode.react').then(module => ({ default: module.QRCodeSVG })))
type Choice = { label: string; url: string }
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

function Transfer({ choices, initial, onClose }: {
  choices: Choice[]
  initial: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState(initial)
  const [status, setStatus] = useState('')
  const selected = choices.find(c => c.url === target) ?? choices[0]
  const url = selected.url
  const isApp = url.startsWith('yandexnavi:')
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Ссылка скопирована')
    } catch {
      input.current?.select()
      setStatus('Выделили ссылку. Скопируйте её вручную.')
    }
  }
  const send = async () => {
    try {
      await navigator.share({ title: 'Маршрут из БашГида', url })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus('Не удалось отправить. Скопируйте ссылку вручную.')
      }
    }
  }
  return <dialog className="nav-dialog" ref={dialog} aria-labelledby="nav-heading" onCancel={onClose}
    onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div>
      <button type="button" className="nav-close" aria-label="Закрыть" onClick={onClose}><X size={20} /></button>
      <h2 id="nav-heading">Передать маршрут</h2>
      <label>Где открыть
        <select value={url} onChange={e => { setTarget(e.target.value); setStatus('') }}>
          {choices.map(c => <option key={c.url} value={c.url}>{c.label}</option>)}
        </select>
      </label>
      <div className="nav-qr">
        <Suspense fallback="Создаём QR-код…">
          <QR value={url} size={248} level="M" marginSize={4} title={'QR-код · ' + selected.label} />
        </Suspense>
      </div>
      <p>{isApp ? 'Нужны установленный Яндекс Навигатор и сканер, который открывает ссылки приложений.'
        : local && url.startsWith(location.origin + '/') ? 'Локальная ссылка работает только на этом компьютере. Для телефона выберите внешние карты.'
        : 'Наведите камеру телефона на QR-код или отправьте ссылку.'}</p>
      <input aria-label="Ссылка на маршрут" readOnly value={url} ref={input} onFocus={e => e.target.select()} />
      <div className="nav-row">
        <button type="button" onClick={copy}><Copy size={16} />Копировать</button>
        {typeof navigator.share === 'function' && !isApp &&
          <button type="button" onClick={send}><Share2 size={16} />Отправить</button>}
      </div>
      <small role="status">{status}</small>
      <p>Получатель увидит все точки, включая старт по геолокации. Копия БашГида также содержит время остановок. Заметки останутся у вас.</p>
    </div>
  </dialog>
}

function Links({ links, preferred, onApp }: {
  links: Destination[]
  preferred?: NavigatorId | null
  onApp: (url: string) => void
}) {
  return <>
    <div className="nav-row">
      {links.map(link => {
        const app = link.id === 'navigator'
        return <a key={link.url} data-provider={link.id} href={link.url}
          className={preferred === link.id ? 'nav-default' : undefined}
          title={preferred === link.id ? 'Навигатор по умолчанию' : undefined}
          target={app ? undefined : '_blank'} rel="noopener noreferrer"
          onClick={() => { if (app) onApp(link.url) }}>
          {preferred === link.id && <Navigation size={14} />}{link.label}<ArrowUpRight size={15} />
        </a>
      })}
    </div>
    {links.filter(link => link.id === '2gis').length > 1 &&
      <small>В 2ГИС откройте части по очереди. Остановка 10 соединяет их.</small>}
    {links.some(link => link.id === 'navigator') &&
      <small>Яндекс Навигатор нужно установить на телефон. Если приложение не открылось, выберите Яндекс Карты.</small>}
  </>
}

function NavigationTools({ points, preferred, mode, plan }: {
  points: Point[]
  preferred?: NavigatorId | null
  mode: Mode
  plan?: Plan
}) {
  const [transfer, setTransfer] = useState('')
  const links = destinations(points, mode, preferred)
  if (!links.length) return null
  const own = plan ? sharedTrip(location.origin, mode, plan.stops) : null
  const choices: Choice[] = own ? [{ url: own, label: 'БашГид · копия маршрута' }, ...links] : links
  // On localhost, prefer a complete HTTPS link a different device can actually open.
  const portable = links.find(link => link.id === 'yandex' || (link.id === '2gis' && points.length <= 10))!
  const share = !local && own ? own : portable.url
  return <>
    <Links links={links} preferred={preferred} onApp={setTransfer} />
    <div className="nav-row nav-share">
      <button type="button" onClick={() => setTransfer(share)}><Share2 size={16} />Поделиться</button>
      <button type="button" onClick={() => setTransfer(preferred === 'navigator' && mode === 'auto'
        ? links[0].url : portable.url)}><QrCode size={17} />QR-код</button>
    </div>
    {transfer && <Transfer choices={choices} initial={transfer} onClose={() => setTransfer('')} />}
  </>
}

export function RouteNavigation({ points, plan, preferred }: {
  points: Point[]
  plan: Plan
  preferred?: NavigatorId | null
}) {
  return <div className="nav-tools">
    <strong>Открыть маршрут</strong>
    <small>Выбранное приложение получит точки по порядку и рассчитает путь заново.</small>
    <NavigationTools points={points} mode={plan.travel_mode} plan={plan} preferred={preferred} />
  </div>
}

export function PlaceNavigation({ place, mode, setMode }: {
  place: Attraction; mode: Mode; setMode: (mode: Mode) => void
}) {
  const [open, setOpen] = useState(false)
  const { point, access } = destination(place, mode)
  const [preferred, setPreferred] = useState<NavigatorId | null>(null)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fetch(USER_API + '/users/me', { credentials: 'include', signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(user => { if (!controller.signal.aborted) setPreferred(user?.preferred_navigator ?? null) })
      .catch(() => { /* Choosing an app also works for guests. */ })
    return () => controller.abort()
  }, [open])
  return <div className="nav-tools nav-place">
    <button className="button-primary" type="button" aria-expanded={open} onClick={() => {
      if (!open) setMode(mode)
      setOpen(!open)
    }}>
      <Navigation size={16} /> Как добраться
    </button>
    {open && <>
      <div className="nav-row">
        <button type="button" aria-pressed={mode === 'auto'} onClick={() => setMode('auto')}><Car size={16} />На машине</button>
        <button type="button" aria-pressed={mode === 'pedestrian'} onClick={() => setMode('pedestrian')}><Footprints size={16} />Пешком</button>
      </div>
      {point ? <>
        <small>{access && <>{access} · {point.latitude}, {point.longitude}<br /></>}Маршрут от вашего местоположения построит выбранное приложение.</small>
        <NavigationTools points={[point]} mode={mode} preferred={preferred} />
      </> : <small>Для этого способа передвижения нет координат.</small>}
    </>}
  </div>
}
