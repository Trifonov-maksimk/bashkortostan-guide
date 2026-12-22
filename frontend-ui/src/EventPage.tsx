import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, CalendarDays, Mountain, Route } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { EventCards, VenueImage } from './EventFeed'
import { EventEditor } from './EventEditor'
import { useCalendar } from './useCalendar'
import { categories, dateLabel, relatedRoutes, schedule, weekdays, type Listing } from './eventUtils'
import { fetchRoutes, type Region, type TouristRoute } from './tourismApi'
import { placeUrl, today } from './traveler'
import './trips.css'

function Results({ query }: { query: string }) {
  const { data, error } = useCalendar<Listing[]>('/events?' + query)
  if (error) return <p role="alert">{error} <a href="/events">Открыть всю афишу</a></p>
  if (!data) return <p role="status">Загружаем события…</p>
  if (!data.length) return <div className="trip-panel"><h2>Пока нет событий</h2>
    <p>Выберите другую дату или территорию.</p><a className="inline-link" href="/events">Сбросить фильтры</a></div>
  return <EventCards events={data} />
}

function Calendar() {
  const { data, error } = useCalendar<Region[]>('/regions')
  const [filters, setFilters] = useState(() => new URLSearchParams(location.search))
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(filters)
    if (value) next.set(key, value)
    else next.delete(key)
    history.replaceState(null, '', '/events' + (next.size ? '?' + next : ''))
    setFilters(next)
  }
  return <>
    <div className="trip-title"><div><span className="section-label">ЖИЗНЬ РЕСПУБЛИКИ</span><h1>Афиша Башкортостана</h1></div></div>
    <p className="trip-intro">Выберите день поездки или посмотрите все ближайшие события. Время местное, по Уфе.</p>
    <div className="event-filters trip-panel">
      <label className="trip-field">Дата<input type="date" value={filters.get('day') ?? ''} onChange={e => update('day', e.target.value)} /></label>
      <label className="trip-field">Город или район<select value={filters.get('region_id') ?? ''} onChange={e => update('region_id', e.target.value)}>
        <option value="">Вся республика</option>
        {data?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select></label>
      <label className="trip-field">Тип события<select value={filters.get('category') ?? ''} onChange={e => update('category', e.target.value)}>
        <option value="">Все события</option>
        {Object.entries(categories).map(([k, title]) => <option key={k} value={k}>{title}</option>)}
      </select></label>
      <a className="trip-back" href="/events">Сбросить</a>
    </div>
    {error && <p role="alert">Не удалось загрузить список территорий.</p>}
    <div aria-live="polite"><Results key={filters.toString()} query={filters.toString()} /></div>
  </>
}

function NearbyRoutes({ item }: { item: Listing }) {
  const [routes, setRoutes] = useState<TouristRoute[]>()
  useEffect(() => {
    const ctrl = new AbortController()
    fetchRoutes(ctrl.signal).then(setRoutes).catch(() => { if (!ctrl.signal.aborted) setRoutes([]) })
    return () => ctrl.abort()
  }, [])
  if (!routes) return null
  const matches = relatedRoutes(routes, item)
  if (!matches.routes.length) return <a className="inline-link" href="/#route-list">Все маршруты ↗</a>
  return <section className="event-links">
    <h3>{matches.exact ? 'Маршруты через площадку' : 'Маршруты · ' + item.region.name}</h3>
    {matches.routes.map(route => <a href={'/routes/' + route.id} key={route.id}>{route.name} ↗</a>)}
  </section>
}

function Detail({ id }: { id: string }) {
  const { data: item, error } = useCalendar<Listing>('/events/' + id)
  if (error) return <p role="alert">{error}</p>
  if (!item) return <p role="status">Загружаем событие…</p>
  const place = item.attraction
  const cancelled = item.status === 'cancelled'
  return <article className="event-detail">
    <div>
      <VenueImage item={item} />
      {place?.photo_credit && <a href="/credits"><small>Авторы фотографий ↗</small></a>}
      <NearbyRoutes item={item} />
    </div>
    <div>
      <a className="section-label" href={'/events?region_id=' + item.region_id}>{item.region.name} ↗</a>
      <h1>{item.name}</h1>
      {cancelled ? <strong role="alert">Событие отменено</strong> : item.end_date < today() && <strong>Событие завершилось</strong>}
      <p className="event-date"><CalendarDays size={18} />{schedule(item)}</p>
      <small>{item.start_time ? 'Время местное, по Уфе' : 'Часы работы уточняйте у организатора'}
        {!!item.closed_days.length && ' · Выходные — ' + item.closed_days.map(i => weekdays[i]).join(', ')}</small>
      <p className="event-description">{item.description}</p>
      <dl><dt>Где</dt><dd>{item.venue}
        {place && <a className="inline-link" href={placeUrl(place.slug)}>О площадке и как добраться ↗</a>}</dd>
        <dt>Вход</dt><dd>{item.price || 'Уточняйте у организатора'}</dd></dl>
      <div className="trip-actions">
        <a className="button-primary" href={item.source} target="_blank" rel="noreferrer">Анонс организатора <ArrowUpRight size={17} /></a>
        {!cancelled && item.end_date >= today() && <a className="inline-link" href={'/journeys?event=' + item.id}>Добавить в путешествие ↗</a>}
        {!cancelled && place?.latitude != null && place.longitude != null &&
          <a className="inline-link" href={'/routes/new?place=' + place.id}><Route size={16} />Создать маршрут</a>}
      </div>
      <small>Сведения проверены {dateLabel(item.checked)} Перед поездкой уточните расписание.</small>
    </div>
  </article>
}

export default function EventPage({ page }: { page?: string }) {
  const admin = page === 'admin'
  return <main className="trip-page events-page">
    <header className="place-page-header">
      <a className="logo" href="/" aria-label="БашГид"><span className="logo-icon"><Mountain size={24} /></span>
        <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span></a>
      <div className="header-tools"><a className="inline-link" href={admin ? '/events' : '/#route-list'}>{admin ? 'Афиша' : 'Маршруты'}</a><ThemeToggle /></div>
    </header>
    <div className="trip-body">
      <a href={admin ? '/admin' : page ? '/events' : '/'} className="trip-back"><ArrowLeft size={16} />
        {admin ? 'Админ-панель' : page ? 'Вся афиша' : 'На главную'}</a>
      {admin ? <EventEditor /> : page ? <Detail id={page} /> : <Calendar />}
    </div>
  </main>
}
