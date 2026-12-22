import { useCalendar } from './useCalendar'
import { ArrowUpRight, CalendarDays, MapPin, Music2 } from 'lucide-react'
import { getAttractionImage } from './tourismApi'
import { categories, schedule, type Listing } from './eventUtils'
import './events.css'

export function VenueImage({ item }: { item: Listing }) {
  const url = item.attraction && getAttractionImage(item.attraction)
  const Icon = ['festival', 'concert'].includes(item.category) ? Music2 : CalendarDays
  return <div className="event-image">
    {url ? <img src={url} alt={item.venue} loading="lazy" /> : <Icon size={70} strokeWidth={1.2} aria-hidden />}
    <span>{categories[item.category]}</span>
  </div>
}

export function EventCards({ events }: { events: Listing[] }) {
  return <div className="event-cards">{events.map(item =>
    <a key={item.id} className="event-card" href={'/events/' + item.id}>
      <VenueImage item={item} />
      <div>
        <span className="event-date">{item.status === 'cancelled' && <strong>Отменено · </strong>}{schedule(item)}</span>
        <h3>{item.name}<ArrowUpRight size={20} /></h3>
        <span className="event-venue"><MapPin size={15} />{item.region.name} · {item.venue}</span>
      </div>
    </a>)}</div>
}

export function EventPreview({ placeIds }: { placeIds?: number[] }) {
  const query = placeIds?.length === 1 ? '?attraction_id=' + placeIds[0] : ''
  const { data } = useCalendar<Listing[]>('/events' + query)
  const items = data?.filter(item => !placeIds || (item.attraction_id && placeIds.includes(item.attraction_id)))
  if (!items?.length) return null
  if (placeIds) return <section className="event-links">
    <h3>{placeIds.length === 1 ? 'На этой площадке' : 'События на маршруте'}</h3>
    {items.map(item => <a key={item.id} href={'/events/' + item.id}>
      <span>{item.status === 'cancelled' ? 'Отменено · ' : ''}{schedule(item)}</span>
      {item.name} ↗</a>)}
  </section>
  return <section className="section event-preview">
    <div className="section-heading"><h2>Ближайшие <em>события</em></h2>
      <a className="inline-link" href="/events">Вся афиша <ArrowUpRight size={16} /></a></div>
    <EventCards events={items.slice(0, 3)} />
  </section>
}
