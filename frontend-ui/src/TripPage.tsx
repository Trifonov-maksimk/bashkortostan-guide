import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, Car, Check, Footprints, MapPin, Mountain, Plus, Search, Trash2, X } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { fetchAllPlaces, fetchRoutes, USER_API, type Attraction, type TouristRoute } from './tourismApi'
import { destination, inRegion, resolveStops, tripTime } from './planning'
import { ExportTrack, Optimize, StartHere } from './TripTools'
import { distance, duration, fromCatalog, tripRequest,
  type Directions, type Plan, type Point, type SavedTrip, type Stop, type Visit } from './trips'
import { TripMap } from './TripMap'
import { DownloadButton } from './DownloadButton'
import { RouteNavigation } from './NavigationActions'
import { TripActions } from './TravelActions'
import { EventPreview } from './EventFeed'
import { FacilityPicker } from './FacilityPicker'
import { activity } from './facilities'
import { readSharedTrip, type NavigatorId } from './navigation'
import './trips.css'

const limit = 15
const draftKey = 'bashgid-trip-before-login'
const path = window.location.pathname.replace(/\/$/, '')
const query = new URLSearchParams(window.location.search)
const admin = path.startsWith('/routes/admin')
const personal = path.startsWith('/routes/mine')
const listing = path === '/routes/admin' || path === '/routes/mine'
const id = Number(path.split('/').at(-1)) || undefined
const detail = !admin && !personal && !!id
type Viewer = { is_admin: boolean; preferred_navigator?: NavigatorId | null }
type Loaded = {
  viewer: Viewer | null
  places: Attraction[]
  plan: Plan
  original?: TouristRoute
  list: (TouristRoute | SavedTrip)[]
}
const blank: Plan = { name: '', travel_mode: 'auto', stops: [] }

async function load(signal: AbortSignal, sharedHash: string): Promise<Loaded> {
  if (!/^\/routes\/(new|\d+|mine(\/\d+)?|admin(\/(\d+|new))?)$/.test(path)) throw new Error('Страница не найдена.')
  const profile = await fetch(USER_API + '/users/me', { credentials: 'include', signal }).catch(() => null)
  if ((personal || admin) && !profile?.ok && profile?.status !== 401) {
    throw new Error('Не удалось проверить вход. Обновите страницу.')
  }
  const viewer: Viewer | null = profile?.ok ? await profile.json() : null
  const data: Loaded = { viewer, places: [], plan: blank, list: [] }
  if ((admin && !viewer?.is_admin) || (personal && !viewer)) return data
  if (listing) {
    data.list = admin ? await fetchRoutes(signal) : await tripRequest<SavedTrip[]>('/my-routes', { signal })
    return data
  }
  const publicId = personal ? undefined : id || Number(query.get('copy'))
  if (publicId) {
    data.original = await tripRequest<TouristRoute>('/routes/' + publicId, { signal })
    data.plan = fromCatalog(data.original)
    const selectedMode = query.get('mode')
    if (!detail && !admin && (selectedMode === 'auto' || selectedMode === 'pedestrian')) {
      data.plan.travel_mode = selectedMode
    }
    if (detail) {
      data.places = data.original.stops.map(s => s.attraction)
      return data
    }
  }
  data.places = await fetchAllPlaces(signal)
  if (sharedHash) {
    data.plan = readSharedTrip(sharedHash)
  } else if (personal && id) {
    const { name, travel_mode, stops } = await tripRequest<SavedTrip>('/my-routes/' + id, { signal })
    data.plan = { name, travel_mode, stops }
  } else if (path === '/routes/new' && query.has('suggested')) {
    const draft = sessionStorage.getItem('bashgid-suggestion')
    if (!draft) throw new Error('Поездка доступна в исходной вкладке. Подберите маршрут заново.')
    data.plan = JSON.parse(draft)
  } else if (path === '/routes/new' && query.has('draft')) {
    const draft = sessionStorage.getItem(draftKey)
    if (draft) data.plan = JSON.parse(draft)
  } else if (path === '/routes/new' && query.has('place')) {
    const place = data.places.find(p => p.id === Number(query.get('place')))
    if (place && (destination(place, 'auto').point || destination(place, 'pedestrian').point)) {
      data.plan = { ...blank, travel_mode: destination(place, 'auto').point ? 'auto' : 'pedestrian',
        stops: [{ attraction_id: place.id }] }
    }
  }
  return data
}

function sharedHash() {
  return path === '/routes/new' && location.hash.startsWith('#v') ? location.hash : ''
}

export default function TripPage() {
  const [hash, setHash] = useState(sharedHash)
  useEffect(() => {
    if (path !== '/routes/new') return
    const onChange = () => setHash(sharedHash())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return <TripContent key={hash} hash={hash} />
}

function TripContent({ hash }: { hash: string }) {
  const [data, setData] = useState<Loaded>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal, hash).then(value => {
      if (!controller.signal.aborted) setData(value)
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message || 'Не удалось загрузить поездку.')
    })
    return () => controller.abort()
  }, [hash])
  return <main className="trip-page">
    <header className="place-page-header">
      <a className="logo" href="/" aria-label="БашГид"><span className="logo-icon"><Mountain size={24} /></span>
        <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span></a>
      <div className="header-tools"><a className="inline-link" href="/routes/mine">Мои маршруты</a><ThemeToggle /></div>
    </header>
    <div className="trip-body">
      <a className="trip-back" href={admin ? '/admin' : '/#route-list'}><ArrowLeft size={16} />{admin ? 'В панель администратора' : 'Все маршруты'}</a>
      {error ? <p role="alert">{error} {hash ? <a href="/routes/new">Создать маршрут</a>
        : <a href={window.location.href}>Повторить</a>}</p>
        : !data ? <p role="status">Загружаем маршруты…</p>
        : admin && !data.viewer?.is_admin ? <p>Для публикации нужны права администратора.</p>
        : personal && !data.viewer ? <div><h1>Мои маршруты</h1><p>Войдите, чтобы открыть сохранённые поездки.</p>
          <a href="/login?next=trips" className="button-primary">Войти</a></div>
        : listing ? <TripList initial={data.list} /> : <Planner data={data} />}
    </div>
  </main>
}

function TripList({ initial }: { initial: Loaded['list'] }) {
  const [items, setItems] = useState(initial)
  const [error, setError] = useState('')
  const remove = async (trip: SavedTrip | TouristRoute) => {
    if (!window.confirm('Удалить маршрут «' + trip.name + '»?')) return
    try {
      await tripRequest('/my-routes/' + trip.id, { method: 'DELETE' })
      setItems(list => list.filter(item => item.id !== trip.id))
    } catch { setError('Не удалось удалить маршрут. Попробуйте ещё раз.') }
  }
  return <>
    <div className="trip-title"><h1>{admin ? 'Маршруты каталога' : 'Мои маршруты'}</h1>
      <a className="button-primary" href={admin ? '/routes/admin/new' : '/routes/new'}><Plus size={17} />Создать маршрут</a></div>
    {!items.length && <p>Здесь появятся ваши сохранённые поездки.</p>}
    {!admin && <a className="inline-link" href="/journeys">Мои путешествия ↗</a>}
    {error && <p role="alert">{error}</p>}
    <ul className="trip-list">{items.map(item => <li key={item.id}>
      <a href={path + '/' + item.id}><strong>{item.name}</strong>
        <small>{item.travel_mode === 'auto' ? 'На машине' : 'Пешком'} · Остановок {item.stops.length}</small>
        <ArrowRight size={20} /></a>
      {!admin && <button type="button" aria-label={'Удалить ' + item.name} onClick={() => remove(item)}><Trash2 size={18} /></button>}
    </li>)}</ul>
  </>
}

function useDirections(visits: Visit[], mode: Plan['travel_mode']) {
  const [retry, setRetry] = useState(0)
  const [answer, setAnswer] = useState<{ key: string; result?: Directions; error?: string }>()
  const points = visits.map(v => v.point)
  const body = JSON.stringify({ travel_mode: mode, points })
  const invalid = points.some(p => !p) ? 'Для части остановок нет координат. Смените способ передвижения или замените их.'
    : points.some((p, i) => i && p?.latitude === points[i - 1]?.latitude && p?.longitude === points[i - 1]?.longitude)
      ? 'Две соседние остановки совпадают. Измените порядок.' : ''
  const key = body + ':' + retry
  const ready = visits.length >= 2 && !invalid
  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      tripRequest<Directions>('/directions', { body, method: 'POST', signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setAnswer({ key, result }) })
        .catch(reason => { if (!controller.signal.aborted) setAnswer({ key, error: reason.message }) })
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [body, key, ready])
  const current = ready && answer?.key === key ? answer : null
  return { result: current?.result ?? null, error: invalid || current?.error,
    retry: () => setRetry(value => value + 1), invalid, pending: ready && !current }
}

function Planner({ data }: { data: Loaded }) {
  const { viewer, places, original } = data
  const [plan, setPlan] = useState(data.plan)
  const [description, setDescription] = useState(original?.description ?? '')
  const [difficulty, setDifficulty] = useState(original?.difficulty ?? 'лёгкий')
  const [hours, setHours] = useState(original?.duration_hours?.toString() ?? '')
  const [search, setSearch] = useState('')
  const [picking, setPicking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(query.has('saved') ? 'Маршрут сохранён' : '')
  const mapBlock = useRef<HTMLDivElement>(null)
  const { stops, travel_mode: mode } = plan
  const visits = useMemo(() => resolveStops(stops, places, mode), [stops, places, mode])
  const { result, error, retry, invalid, pending } = useDirections(visits, mode)
  const time = tripTime(visits, result?.route.duration ?? 0)
  const full = stops.length >= limit
  const term = search.trim().toLocaleLowerCase('ru-RU')
  const matches = places.filter(p => destination(p, mode).point && (p.name + ' ' + p.region.name).toLocaleLowerCase('ru-RU').includes(term))
  const change = (patch: Partial<Plan>) => { setMessage(''); setPlan(prev => ({ ...prev, ...patch })) }
  const add = (stop: Stop) => {
    if (full) return
    change({ stops: [...stops, stop] })
    setSearch('')
    setPicking(false)
  }
  const pick = (point: Point) => {
    if (!inRegion(point)) {
      setMessage('Выберите точку в пределах Башкортостана.')
      return
    }
    add({ ...point, name: 'Моя точка ' + (stops.length + 1) })
  }
  const move = (from: number, to: number) => {
    const next = [...stops]
    next.splice(to, 0, ...next.splice(from, 1))
    change({ stops: next })
  }
  const save = async () => {
    if (!viewer) {
      try {
        sessionStorage.setItem(draftKey, JSON.stringify(plan))
        window.location.assign('/login?next=trip')
      } catch { setMessage('Разрешите хранение черновика в браузере перед входом.') }
      return
    }
    setSaving(true)
    try {
      const payload = admin ? { ...plan, description, difficulty, duration_hours: hours ? Number(hours) : null } : plan
      const saved = await tripRequest<{ id: number }>((admin ? '/admin/routes' : '/my-routes') + (id ? '/' + id : ''), {
        method: id ? 'PATCH' : 'POST', body: JSON.stringify(payload),
      })
      if (query.has('draft')) {
        try { sessionStorage.removeItem(draftKey) } catch { /* The plan is already saved. */ }
      }
      window.location.assign((admin ? '/routes/' : '/routes/mine/') + saved.id + '?saved=1')
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Не удалось сохранить маршрут.')
      setSaving(false)
    }
  }
  const canSave = plan.name.trim() && stops.length >= 2 && !invalid &&
    stops.every(s => 'attraction_id' in s || s.name.trim()) &&
    (!admin || (description.trim().length >= 5 && difficulty.trim() && result))
  return <>
    <div className="trip-title">
      <div><span className="section-label">{detail ? 'ГОТОВЫЙ МАРШРУТ' : admin ? 'РЕДАКТОР КАТАЛОГА' : 'КОНСТРУКТОР ПОЕЗДКИ'}</span>
        <h1>{detail ? plan.name : admin ? 'Маршрут каталога' : personal ? 'Моя поездка' : 'Свой маршрут'}</h1></div>
      {detail && <div className="route-entry">
        {viewer?.is_admin && <a className="inline-link" href={'/routes/admin/' + id}>Редактировать</a>}
        <a className="button-primary" href={'/routes/new?copy=' + id + '&mode=' + mode}>Взять за основу <ArrowRight size={16} /></a>
      </div>}
    </div>
    {detail && original && <p className="trip-intro">{original.description} · {original.difficulty}
      {original.duration_hours ? ' · Вся программа ≈ ' + original.duration_hours.toLocaleString('ru-RU') + ' ч' : ''}</p>}
    {(detail || personal) && id && <TripActions kind={personal ? 'trips' : 'routes'} id={id} name={plan.name} />}
    {(detail || personal) && id && <div className="route-entry"><a className="inline-link"
      href={'/journeys/new?' + (personal ? 'personal' : 'route') + '=' + id}>Создать путешествие по маршруту ↗</a></div>}
    {path === '/routes/new' && <div className="route-entry">
      <a href="/discover" className="inline-link">Подобрать путешествие ↗</a>
      <a href="/discover#nearby" className="inline-link">Рядом со мной ↗</a>
    </div>}
    <div className="trip-layout">
      <section className="trip-panel" aria-label="План поездки" inert={saving}>
        {!detail && <label className="trip-field">Название маршрута
          <input maxLength={200} value={plan.name} onChange={e => change({ name: e.target.value })} placeholder="Например, Выходные в Уфе" /></label>}
        {admin && <>
          <label className="trip-field">Описание<textarea maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} /></label>
          <div className="trip-pair">
            <label className="trip-field">Сложность<input maxLength={50} value={difficulty} onChange={e => setDifficulty(e.target.value)} /></label>
            <label className="trip-field">Программа, ч<input type="number" min=".1" max="1000" step=".1" value={hours} onChange={e => setHours(e.target.value)} /></label>
          </div>
        </>}
        <div className="trip-mode" role="group" aria-label="Способ передвижения">
          <button aria-pressed={mode === 'auto'} onClick={() => change({ travel_mode: 'auto' })}><Car size={18} />На машине</button>
          <button aria-pressed={mode === 'pedestrian'} onClick={() => change({ travel_mode: 'pedestrian' })}><Footprints size={18} />Пешком</button>
        </div>
        <button className="trip-jump" onClick={() => mapBlock.current?.scrollIntoView({ block: 'center' })}>
          <MapPin size={15} />{result ? distance(result.route.distance) + ' · ' + duration(result.route.duration) + ' · На карте' : 'К карте'}
        </button>
        {!detail && !admin && <StartHere key={JSON.stringify(stops)} full={full} stops={stops}
          onChange={next => { setPicking(false); change({ stops: next }) }} />}
        {!detail && stops.length >= 4 && result && <Optimize
          visits={visits} mode={mode} seconds={result.route.duration}
          apply={order => change({ stops: order.map(i => stops[i]) })} />}
        <div className="trip-row"><h2>Остановки · {stops.length}</h2>
          {!detail && stops.length > 1 && <button onClick={() => change({ stops: [...stops].reverse() })}><ArrowUpDown size={15} />В обратном порядке</button>}</div>
        <ol className="trip-stops">{visits.map(({ name, place, point, access, minutes }, i) => {
          const stop = stops[i]
          const leg = result?.route.legs[i - 1]
          const offset = result?.waypoints[i]?.distance
          return <li key={i}>
            {leg && <small className="trip-leg">{distance(leg.distance)} · {duration(leg.duration)}</small>}
            <div className="trip-stop">
              <span className="trip-number">{i + 1}</span>
              <div className="trip-stop-text">
                {place ? <a href={'/places/' + place.slug} target="_blank" rel="noreferrer">{name} ↗</a>
                  : point ? <input value={name} maxLength={200} aria-label={'Название точки ' + (i + 1)}
                    onChange={e => change({ stops: stops.map((s, j) => j === i ? { ...stop, name: e.target.value } : s) })} />
                  : <strong>{name}</strong>}
                {place && <small>{place.region.name}</small>}
                {access && point && <small><b>{access}</b> · {point.latitude}, {point.longitude}</small>}
                {!point && <small className="trip-warning">Нет координат для этого режима</small>}
                {!place && point && <small>{point.latitude}, {point.longitude}</small>}
                {detail ? minutes != null && <small>На месте · {duration(minutes * 60)}</small>
                  : <label className="trip-visit">На месте, мин
                    <input type="number" min="0" max="1440" step="1" aria-label={'Минут на месте · ' + (i + 1)}
                      placeholder={String(place?.duration_minutes ?? '—')} value={stop.visit_minutes ?? ''}
                      onChange={e => {
                        const field = e.currentTarget
                        if (field.reportValidity()) {
                          const visit_minutes = field.value === '' ? null : field.valueAsNumber
                          change({ stops: stops.map((s, j) => i === j ? { ...s, visit_minutes } : s) })
                        }
                      }} />
                  </label>}
                {offset != null && offset > 75 && <small className="trip-warning">До точки на дороге {distance(offset)} по прямой</small>}
                {'attraction_id' in stop && (admin
                  ? <textarea aria-label={'Заметка к остановке ' + (i + 1)} placeholder="Заметка" maxLength={1000} value={stop.notes ?? ''}
                      onChange={e => change({ stops: stops.map((s, j) => i === j ? { ...stop, notes: e.target.value } : s) })} />
                  : stop.notes && <p>{stop.notes}</p>)}
              </div>
              {!detail && <div className="trip-actions">
                <button disabled={!i} aria-label={'Поднять ' + name} onClick={() => move(i, i - 1)}><ArrowUp size={16} /></button>
                <button disabled={i === stops.length - 1} aria-label={'Опустить ' + name} onClick={() => move(i, i + 1)}><ArrowDown size={16} /></button>
                <button aria-label={'Убрать ' + name} onClick={() => change({ stops: stops.filter((_, j) => j !== i) })}><X size={16} /></button>
              </div>}
            </div>
          </li>
        })}</ol>
        {!detail && !full && <div className="trip-add">
          <label className="trip-field">Добавить место
            <span><Search size={16} /><input type="search" placeholder="Название или район" value={search} onChange={e => setSearch(e.target.value)} /></span>
          </label>
          {term && <div className="trip-results">
            {matches.length ? matches.map(place => <button key={place.id} onClick={() => add({ attraction_id: place.id })}>
              <span>{place.name}<small>{place.region.name}</small></span><Plus size={17} /></button>) : <p>Мест с координатами не найдено.</p>}
          </div>}
          {!admin && <button className="trip-pick" aria-pressed={picking} onClick={() => {
            setPicking(!picking)
            if (!picking) mapBlock.current?.scrollIntoView({ block: 'center' })
          }}><MapPin size={16} />{picking ? 'Отменить выбор точки' : 'Указать точку на карте'}</button>}
        </div>}
        {!detail && <div className="trip-save">
          {full && <p>Добавлено максимальное число остановок — {limit}.</p>}
          <button className="button-primary" disabled={!canSave || saving} onClick={save}><Check size={17} />
            {saving ? 'Сохраняем…' : admin ? 'Опубликовать маршрут' : !viewer ? 'Войти и сохранить' : personal ? 'Сохранить изменения' : 'Сохранить маршрут'}
          </button>
          <small>{admin ? 'После публикации маршрут увидят все.' : 'Личная поездка будет доступна только вам в разделе «Мои маршруты».'}</small>
        </div>}
        {message && <p role="status">{message}</p>}
      </section>
      <section className="trip-visual" ref={mapBlock}>
        <div className="trip-metrics" aria-live="polite">
          {result ? <>
            <div><span>Расстояние</span><strong>{distance(result.route.distance)}</strong></div>
            <div><span>В пути</span><strong>≈ {duration(result.route.duration)}</strong></div>
            <div><span>На месте</span><strong>{time.missing === visits.length ? '—' : duration(time.visiting)}</strong></div>
            <div><span>Всего</span><strong>{time.missing ? 'от ' : '≈ '}{duration(time.total)}</strong></div>
          </> : error ? <div role="alert">{error} {!invalid && <button onClick={retry}>Повторить</button>}</div>
            : <p>{pending ? 'Строим путь по дорогам…' : stops.length ? 'Добавьте следующую остановку.' : 'Выберите минимум две остановки.'}</p>}
        </div>
        {result && <div className="trip-row trip-export">
          <small>{time.missing ? 'Не задано время на месте для ' + time.missing + ' из ' + visits.length + ' остановок.'
            : 'Включено время на всех остановках.'}</small>
          <ExportTrack name={plan.name} visits={visits} result={result} />
        </div>}
        {picking && <div className="trip-row"><span>{message || 'Нажмите на карту, чтобы добавить точку'}</span><button onClick={() => { setPicking(false); setMessage('') }}>Отмена</button></div>}
        <TripMap visits={visits} result={result} onPick={picking && !full && !saving ? pick : undefined} />
        {!admin && <FacilityPicker route={result ?? undefined} origin={visits[0]?.point ?? undefined} full={full}
          existing={visits.flatMap(v => v.point ? [v.point] : [])}
          onAdd={detail ? undefined : hit => {
            const facility = activity(hit.item)
            const updated = [...stops]
            updated.splice(hit.before ?? stops.length, 0, { ...facility.point!, name: facility.title, visit_minutes: facility.minutes })
            change({ stops: updated })
            setPicking(false)
          }} />}
        {result && !admin && <DownloadButton plan={plan} visits={visits} result={result} routeId={detail ? id : undefined} />}
        {visits.length >= 2 && !invalid && <RouteNavigation
          points={visits.flatMap(v => v.point ? [v.point] : [])}
          plan={plan} preferred={viewer?.preferred_navigator} />}
        <p className="trip-footnote">Расчёт по данным OpenStreetMap без пробок. В итог входят дорога и указанное время на месте.
          {visits.some(v => v.access) && ' Путь от парковки или начала тропы до самого объекта учитывайте отдельно.'}
          {result?.waypoints.some(w => w.distance > 75) && ' Оранжевые точки показывают ближайшие участки пути. Расстояние от дороги до места в расчёт не входит.'}
          {' '}Проверьте доступность дорог и троп перед выездом.</p>
        {detail && <EventPreview placeIds={visits.flatMap(v => v.place ? [v.place.id] : [])} />}
      </section>
    </div>
  </>
}
