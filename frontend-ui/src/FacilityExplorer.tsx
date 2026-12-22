import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BedDouble, Coffee, Fuel, LocateFixed, MapPin, ParkingSquare, Tent, X } from 'lucide-react'
import * as L from 'leaflet'
import { MarkerClusterGroup } from 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { addOsmBasemap, BASHKORTOSTAN_BOUNDS, OSM_CREDIT } from './osmBasemap'
import { distance, tripRequest, type Directions, type Point } from './trips'
import { inRegion } from './planning'
import { fetchRegions, TOURISM_API, type Region } from './tourismApi'
import { along, filterFacilities, kinds, label, position, type Facility, type Hit, type Kind } from './facilities'
import './facilities.css'

const icons = { hotel: BedDouble, cafe: Coffee, camp: Tent, parking: ParkingSquare, fuel: Fuel }
const symbols = { hotel: 'H', cafe: '☕', camp: '△', parking: 'P', fuel: 'АЗС' }
const options = Object.keys(kinds) as Kind[]
type Props = {
  route?: Directions
  origin?: Point
  onAdd?: (hit: Hit) => void
  full?: boolean
  existing?: Point[]
}
function FacilityMap({ hits, route, origin, selected, choose }: Props & {
  hits: Hit[]; selected?: Hit; choose: (item: Hit) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const leaflet = useRef<L.Map | null>(null)
  const recenter = useRef<() => void>(() => {})
  useEffect(() => {
    const map = L.map(container.current!, {
      minZoom: 5, maxZoom: 18, zoomSnap: .25, scrollWheelZoom: false,
      zoomControl: false, maxBounds: BASHKORTOSTAN_BOUNDS.pad(.25),
    }).fitBounds(BASHKORTOSTAN_BOUNDS)
    leaflet.current = map
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    const remove = addOsmBasemap(map, () => recenter.current(), 'Показать результаты')
    const resize = new ResizeObserver(() => map.invalidateSize())
    resize.observe(container.current!)
    return () => { resize.disconnect(); remove(); map.remove(); leaflet.current = null }
  }, [])

  useEffect(() => {
    const map = leaflet.current!
    const layers = L.layerGroup().addTo(map)
    const bounds = L.latLngBounds([])
    if (route) {
      const line = L.polyline(route.route.geometry.coordinates.map(([x,y]) => [y,x] as L.LatLngTuple),
        { weight: 5, color: '#185e4e', attribution: OSM_CREDIT, interactive: false }).addTo(layers)
      bounds.extend(line.getBounds())
    } else if (origin) {
      const point = L.latLng(origin.latitude,origin.longitude)
      bounds.extend(point)
      L.circleMarker(point,{ color: '#173f31', weight: 3, fillOpacity: 1, fillColor: '#fffdf4', radius: 9 })
        .bindTooltip('Точка поиска').addTo(layers)
    }
    const group = new MarkerClusterGroup({ animate: false, showCoverageOnHover: false, maxClusterRadius: 44,
      iconCreateFunction: cluster => L.divIcon({ className: 'tourism-marker-cluster',
        html: '<span>' + cluster.getChildCount() + '</span>', iconSize: [42,42] }) })
    layers.addLayer(group as unknown as L.Layer)
    const markers = hits.map(hit => {
      const f = hit.item
      const point = L.latLng(f.latitude, f.longitude)
      bounds.extend(point)
      const title = label(f)
      const text = document.createElement('span')
      text.textContent = title
      return L.marker(point, { icon: L.divIcon({ className: 'facility-pin is-' + f.kind, html: symbols[f.kind], iconSize: [32,32] }),
        title, alt: title }).bindTooltip(text).on('click', () => choose(hit))
    })
    group.addLayers(markers)
    recenter.current = () => map.fitBounds(bounds.isValid() ? bounds : BASHKORTOSTAN_BOUNDS,
      { padding: [32,32], maxZoom: 15, animate: false })
    recenter.current()
    return () => { layers.remove() }
  }, [hits, route, origin, choose])

  useEffect(() => {
    if (!selected) return
    const map = leaflet.current!
    const f = selected.item
    const point = L.latLng(f.latitude, f.longitude)
    map.setView(point, Math.max(16, map.getZoom()), { animate: false })
    const ring = L.circleMarker(point, { radius: 23, fillOpacity: .13, color: '#ab5425', interactive: false }).addTo(map)
    return () => { ring.remove() }
  }, [selected])
  return <div className="facility-map" ref={container} role="application" aria-label="Карта инфраструктуры" />
}

export default function FacilityExplorer({ route, origin, onAdd, full, existing }: Props) {
  const [items, setItems] = useState<Facility[]>()
  const [regions, setRegions] = useState<Region[]>([])
  const [failure, setFailure] = useState('')
  const [locationError, setLocationError] = useState('')
  const [point, setPoint] = useState(origin)
  const [radius, setRadius] = useState(2000)
  const [selected, choose] = useState<Hit>()
  const [kind, setKind] = useState('')
  const [area, setArea] = useState(0)
  const [search, setSearch] = useState('')
  const [count, setCount] = useState(30)
  const [everywhere, setEverywhere] = useState(false)
  const [retry, setRetry] = useState(0)
  const road = everywhere ? undefined : route
  const center = everywhere || road ? undefined : point
  const focus = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    Promise.all([tripRequest<Facility[]>('/facilities', { signal: ctrl.signal }), fetchRegions(ctrl.signal)])
      .then(([rows, areas]) => { setItems(rows); setRegions(areas) })
      .catch(() => { if (!ctrl.signal.aborted) setFailure('Не удалось загрузить объекты.') })
    return () => ctrl.abort()
  }, [retry])
  const near = useMemo(() => along(items ?? [], radius, road, center), [items, radius, road, center])
  const hits = useMemo(() => filterFacilities(near, regions, kind, area, search), [near, regions, kind, area, search])
  const names = useMemo(() => new Map(regions.map(r => [r.id, r.name])), [regions])
  const chosen = selected?.item
  const duplicate = chosen && existing?.some(p => p.latitude === chosen.latitude && p.longitude === chosen.longitude)
  useEffect(() => {
    if (chosen && focus.current) focus.current.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  function clear() { choose(undefined); setCount(30) }
  function locate() {
    if (!navigator.geolocation) return setLocationError('Геолокация недоступна.')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!inRegion(coords)) { setLocationError('Вы за пределами карты Башкортостана.'); return }
      setPoint({ latitude: coords.latitude, longitude: coords.longitude })
      setEverywhere(false)
      setArea(0)
      setLocationError('')
      clear()
    }, () => setLocationError('Нет доступа к геопозиции. Выберите территорию.'), { timeout: 10000 })
  }
  if (failure) return <p role="alert">{failure} <button onClick={() => { setFailure(''); setRetry(n => n+1) }}>Повторить</button></p>
  if (!items) return <p role="status">Загружаем инфраструктуру…</p>
  return <div className="facilities">
    <div className="facility-types">
      <button aria-pressed={!kind} onClick={() => { setKind(''); clear() }}>Все</button>
      {options.map(k => {
        const Icon = icons[k]
        return <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); clear() }}>
          <Icon size={17} />{kinds[k]}</button>
      })}
    </div>
    <div className="facility-controls">
      <input aria-label="Найти объект" placeholder="Название или адрес" type="search" value={search}
        onChange={e => { setSearch(e.target.value); clear() }} />
      <select aria-label="Территория" value={area} onChange={e => { setArea(Number(e.target.value)); clear() }}>
        <option value={0}>Все территории</option>
        {regions.filter(r => r.map_key || items.some(f => f.region_id === r.id)).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      {(road || center) && <select aria-label="Радиус поиска" value={radius} onChange={e => { setRadius(Number(e.target.value)); clear() }}>
        {[250,500,1000,2000,5000,10000,25000].map(r => <option key={r} value={r}>До {distance(r)}</option>)}
      </select>}
      {!route && !origin && <button onClick={locate}><LocateFixed size={17} />Рядом со мной</button>}
      {(route || point) && <button onClick={() => { setEverywhere(!everywhere); clear() }}>
        {everywhere ? route ? 'Вдоль маршрута' : 'У точки' : 'Вся республика'}</button>}
    </div>
    {locationError && <p role="alert">{locationError}</p>}
    <p className="facility-count" role="status">Найдено · {hits.length}
      {road ? ' · Расстояние до линии пути по прямой. Длина заезда зависит от дорог.' : center ? ' · По прямой от точки поиска' : ''}</p>
    <div className="facility-layout">
      <div className="facility-sidebar">
        {chosen && <div className="facility-card" ref={focus}>
          <button className="facility-close" aria-label="Закрыть карточку объекта" onClick={() => choose(undefined)}><X size={17} /></button>
          <small>{kinds[chosen.kind]} · {names.get(chosen.region_id)}</small>
          <h3>{label(chosen)}</h3>
          <p>{chosen.address || 'Адрес не указан'}<br />{position(chosen)}</p>
          <p>{chosen.hours || 'Часы работы уточняйте на месте'}
            {chosen.paid != null && (chosen.paid ? ' · Платно' : ' · Бесплатно')}</p>
          <a href={chosen.source} target="_blank" rel="noreferrer" className="inline-link">Источник · {chosen.observed} ↗</a>
          {onAdd ? <button disabled={full || duplicate} className="button-primary" onClick={() => onAdd(selected)}>
            {full ? 'Достигнут лимит остановок' : duplicate ? 'Уже в маршруте' : 'Добавить остановку'}</button> :
            <a className="button-primary" href={'/journeys?facility=' + chosen.id}>Добавить в путешествие <ArrowUpRight size={17} /></a>}
        </div>}
        <div className="facility-list">
          {!hits.length && <p>Попробуйте другой тип объекта, район или радиус поиска.</p>}
          {hits.slice(0,count).map(hit => {
            const f = hit.item
            const Icon = icons[f.kind]
            return <button key={f.id} className="facility-row" aria-pressed={chosen?.id === f.id} onClick={() => choose(hit)}>
              <Icon size={19} /><span><strong>{label(f)}</strong><small>{names.get(f.region_id)} · {f.address || position(f)}</small></span>
              {hit.metres != null ? <small>{distance(hit.metres)}</small> : <MapPin size={15} />}</button>
          })}
          {hits.length > count && <button onClick={() => setCount(n => n+30)}>Показать ещё</button>}
        </div>
      </div>
      <FacilityMap hits={hits} route={road} origin={center} selected={selected} choose={choose} />
    </div>
    <p className="facility-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Участники OpenStreetMap</a> ·
      {' '}<a href={TOURISM_API + '/facilities/snapshot'}>Исходная выборка ODbL 1.0</a> и правки редакции. Уточните режим работы и доступность перед поездкой. Для площадных объектов отмечена точка внутри контура.</p>
  </div>
}
