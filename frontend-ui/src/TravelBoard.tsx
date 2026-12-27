import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Award, BookOpen, Camera, Check, Compass, Footprints, Heart, Landmark, Map as MapIcon, MapPin, Mountain, Pencil, Plus, Route, Star, Trash2, UserRound } from 'lucide-react'
import { fetchAllPlaces, fetchRegions, getAttractionImage, type Attraction, type Region } from './tourismApi'
import { placeUrl, travelRequest, tripUrl, useTravel, visitDate, type Travel, type Visit } from './traveler'
import { PlaceActions, TripActions } from './TravelActions'
import { ReviewPhotos } from './PhotoEditor'
import { sharedTrip } from './navigation'
import { achievements, matchesFilter, coverage } from './passport'
import './travel-board.css'

const TourismMap = lazy(() => import('./TourismMap').then(m => ({ default: m.TourismMap })))
const tabs = [
  ['passport', 'Паспорт', Compass], ['favorites', 'Избранное', Heart], ['map', 'Моя карта', MapIcon],
  ['awards', 'Достижения', Award], ['diary', 'Дневник', BookOpen], ['profile', 'Профиль', UserRound],
] as const
function section() {
  return tabs.find(([key]) => location.hash === '#' + key)?.[0] ?? 'passport'
}

export default function TravelBoard({ name, children }: { name: string; children: ReactNode }) {
  const [tab, setTab] = useState(section)
  const { data, error, refresh } = useTravel()
  useEffect(() => {
    const change = () => setTab(section())
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return <>
    <nav className="travel-tabs" aria-label="Мой Башкортостан">
      {tabs.map(([key, title, Icon]) => <a key={key} href={'#' + key} aria-current={tab === key ? 'page' : undefined}>
        <Icon size={17} />{title}
      </a>)}
    </nav>
    {tab === 'profile' ? children : <section className="travel-board">
      {error ? <p role="alert">{error} <button className="travel-btn" onClick={refresh}>Повторить</button></p>
        : !data?.passport ? <p role="status">Открываем паспорт…</p>
        : tab === 'passport' ? <PassportView name={name} data={data} />
        : tab === 'diary' ? <Diary data={data} />
        : tab === 'awards' ? <Awards data={data} />
        : <Catalog tab={tab} data={data} />}
    </section>}
  </>
}

const icons = { step: Footprints, peaks: Mountain, cities: Landmark, photos: Camera, traveler: Compass, districts: MapIcon }

function PassportView({ name, data }: { name: string; data: Travel }) {
  const p = data.passport!
  const completed = data.routes.filter(r => r.completed)
  const badges = achievements(data)
  const percent = coverage(data)
  const { record } = useTravel()
  return <>
    <div className="passport-cover">
      <div>
        <span><Compass size={19} /> Паспорт путешественника</span>
        <h2>{name}</h2>
        <p>Посещено {data.visited.length} из {p.places} мест каталога</p>
        <a className="travel-btn" href="/discover">Подобрать путешествие</a>
        <a className="travel-btn" href="/pocket.html">Загрузки</a>
      </div>
      <div className="passport-stamp"><Mountain size={30} strokeWidth={1.3} /><strong>{percent.toLocaleString('ru-RU')}%</strong>исследовано</div>
    </div>
    <div className="passport-stats">
      <a href="#map"><strong>{p.districts} <small>/ {p.total_districts}</small></strong>Районы</a>
      <a href="#map"><strong>{p.cities} <small>/ {p.total_cities}</small></strong>Города</a>
      <a href={completed.length ? '#completed' : '/#route-list'}><strong>{completed.length}</strong>Пройдено маршрутов</a>
      <a href="#awards"><strong>{badges.filter(b => b.earned).length} <small>/ {badges.length}</small></strong>Достижения</a>
    </div>
    <div className="travel-line">
      <h2>Мои поездки</h2>
      <button className="travel-btn" onClick={() => record()}><Plus size={16} />Добавить посещение</button>
    </div>
    <p>Отмечайте места в дневнике. Повторные визиты сохраняются в истории и не увеличивают число уникальных мест.</p>
    <div className="travel-actions">
      <a href="#favorites" className="inline-link"><Heart size={16} /> Избранное · {data.favorites.length + data.routes.filter(r => r.favorite).length}</a>
      <a href="#diary" className="inline-link"><BookOpen size={16} /> Дневник</a>
      <a href="/routes/mine" className="inline-link"><Route size={16} /> Мои маршруты</a>
      <a href="/journeys" className="inline-link"><Route size={16} /> Мои путешествия</a>
      <a href="/community?tab=me" className="inline-link">Мой профиль в сообществе</a>
      <a href="/community?tab=feed" className="inline-link">Подписки</a>
      <a href="/notifications" className="inline-link">Уведомления</a>
      <a href="/notifications?tab=mine" className="inline-link">Мои обращения</a>
      <a href="/routes/new" className="inline-link"><Plus size={16} /> Создать маршрут</a>
    </div>
    {!!completed.length && <><h3 id="completed">Пройденные маршруты</h3><RouteRows items={completed} /></>}
  </>
}

function Awards({ data }: { data: Travel }) {
  const badges = achievements(data)
  return <>
    <h2>Достижения</h2>
    <p>Получено {badges.filter(b => b.earned).length} из {badges.length}. Прогресс обновляется по журналу посещений и опубликованным фотографиям.</p>
    <div className="badge-grid">
      {badges.map(({ title, goal, icon, count, max, earned }) => {
        const Icon = icons[icon]
        return <article className={earned ? 'earned' : ''} key={title}>
          <div className="travel-line"><span className="badge-icon"><Icon size={26} /></span>
            <strong>{earned ? <><Check size={14} /> Получено</> : Math.min(count, max) + ' / ' + max}</strong>
          </div>
          <h3>{title}</h3><p>{goal}</p>
          <progress aria-label={title} value={Math.min(count, max)} max={max || 1} />
        </article>
      })}
    </div>
  </>
}

function RouteRows({ items }: { items: Travel['routes'] }) {
  return items.map(r => <article className="journey-row" key={r.kind + r.id}>
    <div><small>{r.kind === 'trips' ? 'Личная поездка' : 'Маршрут каталога'}</small>
      <h3><a href={tripUrl(r.kind, r.id)}>{r.name} ↗</a></h3></div>
    <TripActions kind={r.kind} id={r.id} name={r.name} />
  </article>)
}

function Catalog({ data, tab }: { data: Travel; tab: 'map' | 'favorites' }) {
  const [places, setPlaces] = useState<Attraction[]>()
  const [regions, setRegions] = useState<Region[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    Promise.all([fetchAllPlaces(ctrl.signal), fetchRegions(ctrl.signal)])
      .then(([all, areas]) => { setPlaces(all); setRegions(areas) })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true) })
    return () => ctrl.abort()
  }, [])
  if (failed) return <p role="alert">Не удалось открыть каталог. <a href={location.href} onClick={() => location.reload()}>Обновить</a></p>
  if (!places) return <p role="status">Загружаем места…</p>
  return tab === 'map' ? <PersonalMap places={places} regions={regions} data={data} />
    : <Favorites data={data} places={places} />
}

function Favorites({ data, places }: { data: Travel; places: Attraction[] }) {
  const [selected, setSelected] = useState<number[]>([])
  const [list, setList] = useState<'favorites' | 'wanted'>('favorites')
  const items = places.filter(p => data[list].includes(p.id))
  const routes = data.routes.filter(r => r.favorite)
  const ids = selected.filter(id => items.some(p => p.id === id))
  const toggle = (id: number) => setSelected(ids.includes(id) ? ids.filter(n => n !== id) : [...ids, id])
  return <>
    <div className="travel-line"><h2>Избранное</h2>
      <a className="inline-link" href="#map"><MapIcon size={16} />Моя карта</a></div>
    <div className="travel-actions">
      <button className="travel-btn" aria-pressed={list === 'favorites'} onClick={() => { setList('favorites'); setSelected([]) }}>Места · {data.favorites.length}</button>
      <button className="travel-btn" aria-pressed={list === 'wanted'} onClick={() => { setList('wanted'); setSelected([]) }}>Хочу посетить · {data.wanted.length}</button>
    </div>
    {items.length ? <>
      <div className="travel-line route-selection">
        <span>Выберите от 2 до 15 мест в порядке поездки. Выбрано {ids.length}.</span>
        {ids.length >= 2 && <a className="button-primary" href={sharedTrip(location.origin, 'auto', ids.map(attraction_id => ({ attraction_id })))}>
          <Route size={16} />Создать маршрут</a>}
      </div>
      {items.map(p => {
        const image = getAttractionImage(p)
        const order = ids.indexOf(p.id)
        return <article key={p.id} className="journey-row">
          <div className="saved-place">
            {image ? <img loading="lazy" src={image} alt="" /> : <MapPin size={24} />}
            <div><small>{p.region.name}</small><h3><a href={placeUrl(p.slug)}>{p.name} ↗</a></h3></div>
          </div>
          {p.latitude == null || p.longitude == null ? <small>Нет координат для маршрута</small> :
            <button className="travel-btn" aria-pressed={order >= 0} aria-label={'В маршрут · ' + p.name}
              onClick={() => toggle(p.id)} disabled={ids.length === 15 && order < 0}>
              {order >= 0 ? 'Остановка ' + (order + 1) + ' ×' : '+ В маршрут'}
            </button>}
          <PlaceActions place={p} />
        </article>
      })}
    </> : <p>Здесь пока нет мест. <a className="inline-link" href="/#places">Открыть каталог ↗</a></p>}
    <h3>Избранные маршруты · {routes.length}</h3>
    {routes.length ? <RouteRows items={routes} /> : <p>Нажмите сердечко на странице поездки. <a className="inline-link" href="/#route-list">Выбрать маршрут ↗</a></p>}
  </>
}

function PersonalMap({ data, places, regions }: { data: Travel; places: Attraction[]; regions: Region[] }) {
  const [regionId, setRegionId] = useState('all')
  const [filter, setFilter] = useState('all')
  const categories = useMemo(() => [...new Map(places.map(p => [p.category_id, p.category])).values()], [places])
  const filtered = useMemo(() => places.filter(p => matchesFilter(data, filter, p.id)), [data, filter, places])
  const missing = filtered.filter(p => (p.latitude == null || p.longitude == null) &&
    (regionId === 'all' || p.region_id === Number(regionId) || p.region.parent_id === Number(regionId)))
  return <div className="personal-map">
    <h2>Моя карта</h2>
    <div className="travel-actions">
      {Object.entries({ all: 'Все места', visited: 'Посещено', wanted: 'Хочу посетить', unseen: 'Ещё не посещено', favorites: 'Избранное' })
        .map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key}
          className={'travel-btn pin-' + key} onClick={() => setFilter(key)}>
          {key === 'favorites' && <Heart size={15} />}{label}
        </button>)}
    </div>
    <Suspense fallback={<p>Загружаем карту…</p>}>
      <TourismMap travel={data} attractions={filtered} categories={categories} regions={regions}
        regionId={regionId} onRegionChange={setRegionId} />
    </Suspense>
    {!!missing.length && <details><summary>Без координат на карте · {missing.length}</summary>
      {missing.map(p => <p key={p.id}><a href={placeUrl(p.slug)}>{p.name} ↗</a></p>)}
    </details>}
  </div>
}

function Diary({ data }: { data: Travel }) {
  const { record, remove, busy } = useTravel()
  const [entries, setEntries] = useState<Visit[]>()
  const [failed, setFailed] = useState(false)
  const [year, setYear] = useState('')
  useEffect(() => {
    const ctrl = new AbortController()
    travelRequest<Visit[]>('/visits', { signal: ctrl.signal })
      .then(rows => { setEntries(rows); setFailed(false) })
      .catch(() => { if (!ctrl.signal.aborted) setFailed(true) })
    return () => ctrl.abort()
  }, [data])
  const years = [...new Set(entries?.map(v => v.visited_on.slice(0, 4)))]
  const chosen = years.includes(year) ? year : ''
  return <>
    <div className="travel-line"><h2>Дневник путешествий</h2>
      <button className="travel-btn" disabled={busy} onClick={() => record()}><Plus size={16} />Добавить посещение</button>
    </div>
    <p>Личные записи, оценки и фотографии видны только вам.</p>
    {failed ? <p role="alert">Не удалось загрузить записи. <button className="travel-btn" onClick={() => location.reload()}>Повторить</button></p>
      : !entries ? <p role="status">Открываем дневник…</p>
      : !entries.length ? <p>Добавьте первое посещение, чтобы получить отметку в паспорте.</p> : <>
        <label className="visit-year">Год поездки<select value={chosen} onChange={e => setYear(e.target.value)}>
          <option value="">Все годы</option>{years.map(y => <option key={y}>{y}</option>)}
        </select></label>
        {entries.filter(v => v.visited_on.startsWith(chosen)).map(v => <article className="diary-page" key={v.id}>
          <div className="travel-line"><time dateTime={v.visited_on}>{visitDate(v.visited_on)}</time>
            {v.rating && <span><Star size={15} fill="currentColor" /> {v.rating} из 5</span>}
          </div>
          <h3>{v.slug ? <a href={placeUrl(v.slug)}>{v.name} ↗</a> : v.name + ' · В архиве'}</h3>
          {v.notes && <p>{v.notes}</p>}
          <ReviewPhotos diary photos={v.photos} />
          <div className="travel-actions">
            <button className="travel-btn" disabled={busy} onClick={() => record(undefined, v)}><Pencil size={14} />Изменить</button>
            {v.slug && <a className="travel-btn" href={'/community?tab=me&visit=' + v.id}>Рассказать о месте</a>}
            <button className="travel-btn" disabled={busy} onClick={() => remove(v)}><Trash2 size={14} />Удалить</button>
          </div>
        </article>)}
      </>}
  </>
}
