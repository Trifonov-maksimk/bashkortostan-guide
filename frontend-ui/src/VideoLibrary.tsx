import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Backpack, Film, MapPin, Play, Route, X } from 'lucide-react'
import { Favorite } from './TravelActions'
import { placeUrl } from './traveler'
import { resolvePhotoUrl } from './tourismApi'
import { tripRequest } from './trips'
import { duration, feedUrl, filterVideos, vkGroup, type Video } from './videos'
import './videos.css'

function Tile({ item, open, watching }: { item: Video; open: () => void; watching: boolean }) {
  const [hover, setHover] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function stop() {
    window.clearTimeout(timer.current)
    setHover(false)
  }
  const photo = item.cover || item.place?.image_url
  return <article className="film-tile" onPointerEnter={e => {
    if (item.preview && e.pointerType === 'mouse' && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      timer.current = window.setTimeout(() => setHover(true), 700)
  }} onPointerLeave={stop}>
    {photo && !failed ? <img src={resolvePhotoUrl(photo)} alt="" loading="lazy" onError={() => setFailed(true)} /> :
      <Film className="film-placeholder" size={130} strokeWidth={0.55} />}
    {hover && !watching && <iframe title="Превью ВК" tabIndex={-1} aria-hidden="true" inert
      src={item.player + '&autoplay=1&muted=1'} referrerPolicy="strict-origin" />}
    <button type="button" className="film-poster" aria-label={'Смотреть · ' + item.title} onClick={() => { stop(); open() }}>
      <span className="film-badges"><span>{item.portrait ? 'Клип' : 'Видео'}</span>
        {item.duration && <span>{duration(item.duration)}</span>}</span>
      <span className="film-play"><Play fill="currentColor" size={21} /></span>
      <span className="film-byline">
        {item.region && <span><MapPin size={13} /> {item.region.name}</span>}
        <strong>{item.title}</strong>
      </span>
    </button>
  </article>
}

function Viewer({ items, first, close }: { items: Video[]; first: number; close: () => void }) {
  const [index, setIndex] = useState(first)
  const modal = useRef<HTMLDialogElement>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const wheel = useRef(0)
  const v = items[index]
  const place = v.place
  const move = (delta: number) => setIndex(i => Math.min(items.length - 1, Math.max(0, i + delta)))
  useEffect(() => {
    const element = modal.current!
    element.showModal()
    const scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element.close(); document.body.style.overflow = scroll }
  }, [])
  return createPortal(<dialog className="film-modal" ref={modal} aria-label="Башкортостан в кадре"
    onCancel={e => { e.preventDefault(); close() }}
    onKeyDown={e => {
      if (['ArrowDown','ArrowRight','ArrowUp','ArrowLeft'].includes(e.key)) {
        e.preventDefault()
        move(e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)
      }
    }}
    onWheel={e => {
      if (Math.abs(e.deltaY) < 25 || performance.now() - wheel.current < 500 || e.ctrlKey) return
      wheel.current = performance.now(); move(Math.sign(e.deltaY))
    }}
    onTouchStart={e => {
      swipe.current = e.touches.length === 1 && !(e.target as Element).closest('button,a') ?
        { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
    }}
    onTouchCancel={() => { swipe.current = null }}
    onTouchEnd={e => {
      const start = swipe.current
      if (!start) return
      const dx = start.x - e.changedTouches[0].clientX, dy = start.y - e.changedTouches[0].clientY
      if (Math.abs(dy) > 42 && Math.abs(dy) > Math.abs(dx)) {
        if (e.cancelable) e.preventDefault()
        move(Math.sign(dy))
      }
      swipe.current = null
    }}>
    <header><span>Башкортостан в кадре</span>
      <button type="button" aria-label="Закрыть видео" onClick={close}
        onTouchEnd={e => { e.preventDefault(); close() }}><X size={22} /></button></header>
    <div className="film-stage">
      <iframe key={v.id} title={v.title} className={v.portrait ? 'is-portrait' : ''}
        src={v.player + '&autoplay=1'} allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerPolicy="strict-origin" allowFullScreen />
    </div>
    <footer>
      {items.length > 1 && <span className="film-swipe"><ArrowUp size={13} />Листайте здесь вверх или вниз<ArrowDown size={13} /></span>}
      <div className="film-details" aria-live="polite">
        <strong>{v.title}</strong>
        {place && <a href={placeUrl(place.slug)}>{place.name} ↗</a>}
        {v.region && <a href={'/regions/' + v.region.id}>{v.region.name} ↗</a>}
      </div>
      <nav aria-label="Действия с видео">
        {place && <>
          <Favorite kind="places" id={place.id} name={place.name} compact />
          {place.latitude != null && place.longitude != null &&
            <a href={'/?lat=' + place.latitude + '&lon=' + place.longitude + '#district-map'} aria-label="Показать на карте" title="Показать на карте"><MapPin size={19} /></a>}
          {place.routable && <a href={'/routes/new?place=' + place.id} title="Построить маршрут" aria-label="Построить маршрут"><Route size={19} /></a>}
          <a href={'/journeys?place=' + place.id} title="Добавить в путешествие" aria-label="Добавить в путешествие"><Backpack size={19} /></a>
        </>}
        <a href={v.original} target="_blank" rel="noopener noreferrer" title="Открыть оригинал ВК">ВК <ArrowUpRight size={16} /></a>
      </nav>
      {items.length > 1 && <div className="film-switch">
        <button disabled={!index} aria-label="Предыдущее видео" onClick={() => move(-1)}><ArrowUp size={19} /></button>
        <span>{index+1} / {items.length}</span>
        <button disabled={index === items.length-1} aria-label="Следующее видео" onClick={() => move(1)}><ArrowDown size={19} /></button>
      </div>}
    </footer>
  </dialog>, document.body)
}

type Props = { mode: 'home' | 'place' | 'feed'; placeId?: number }

export function VideoLibrary({ mode, placeId }: Props) {
  const [items, setItems] = useState<Video[]>()
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [area, setArea] = useState(0)
  const [active, setActive] = useState<number>()
  const [edges, setEdges] = useState({ start: true, end: true })
  const track = useRef<HTMLDivElement>(null)
  const feed = mode === 'feed'
  const query = mode === 'home' ? '?featured=true' : placeId ? '?attraction_id=' + placeId : ''
  useEffect(() => {
    const ctrl = new AbortController()
    tripRequest<Video[]>('/videos' + query, { signal: ctrl.signal, cache: 'no-store' })
      .then(setItems).catch(() => { if (!ctrl.signal.aborted) setFailed(true) })
    return () => ctrl.abort()
  }, [query])
  useEffect(() => {
    const node = track.current
    if (!node || feed) return
    const update = () => setEdges({ start: node.scrollLeft <= 2, end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2 })
    const observer = new ResizeObserver(update)
    observer.observe(node)
    node.addEventListener('scroll', update)
    return () => { observer.disconnect(); node.removeEventListener('scroll', update) }
  }, [items, feed])
  function slide(delta: number) {
    const node = track.current
    if (!node) return
    const first = node.children[0], second = node.children[1]
    if (first && second) node.scrollBy({ left: delta * (second.getBoundingClientRect().x - first.getBoundingClientRect().x),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  if (!feed && !items?.length) return null
  const rows = filterVideos(items ?? [], area, search)
  const areas = new Map(items?.flatMap(v => v.region ? [[v.region.id, v.region.name] as const] : []))
  return <section className={'film-library ' + (feed ? 'film-feed' : 'section film-strip')} aria-labelledby="film-title">
    <div className="film-head">
      <div>{!feed && <span className="section-label">ВИДЕОПУТЕВОДИТЕЛЬ</span>}
        <h2 id="film-title">{mode === 'place' ? 'Видео об этом месте' : 'Башкортостан в кадре'}</h2></div>
      <div className="film-links">
        {(!feed || !!items?.length) && <a className="inline-link" href={vkGroup} target="_blank" rel="noopener noreferrer">Сообщество ВК ↗</a>}
        {!feed && <a className="inline-link" href={feedUrl}>Все видео <ArrowRight size={16} /></a>}
      </div>
    </div>
    {feed && !!items?.length && <div className="film-search">
      <input type="search" aria-label="Поиск видео" placeholder="Видео, место или район" value={search} onChange={e => setSearch(e.target.value)} />
      {!!areas.size && <select aria-label="Территория видео" value={area} onChange={e => setArea(Number(e.target.value))}>
        <option value={0}>Все территории</option>
        {[...areas].sort((a,b) => a[1].localeCompare(b[1],'ru')).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select>}
    </div>}
    {failed ? <p role="alert">Не удалось загрузить видеотеку. <a className="inline-link" href={feedUrl}>Повторить</a></p> :
      !items ? <p role="status">Загружаем видео…</p> :
      !items.length ? <div className="trip-panel film-empty"><Film size={32} /><h3>Готовим первые выпуски</h3>
        <p>Здесь появятся ролики о местах и маршрутах республики. Пока загляните в наше сообщество.</p>
        <a className="button-primary" target="_blank" rel="noopener noreferrer" href={vkGroup}>Открыть ВКонтакте ↗</a></div> :
      !rows.length ? <p>По вашему запросу нет видео.</p> :
      <div className="film-track" ref={track}>
        {rows.map((v,i) => <Tile key={v.id} item={v} open={() => setActive(i)} watching={active != null} />)}
      </div>}
    {!feed && !(edges.start && edges.end) && <div className="film-arrows">
      <button disabled={edges.start} aria-label="Листать видео назад" onClick={() => slide(-1)}><ArrowLeft size={19} /></button>
      <button disabled={edges.end} aria-label="Листать видео вперёд" onClick={() => slide(1)}><ArrowRight size={19} /></button>
    </div>}
    {active != null && rows[active] && <Viewer items={rows} first={active} close={() => setActive(undefined)} />}
  </section>
}
