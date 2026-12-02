import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, MapPin, Search } from 'lucide-react'
import * as L from 'leaflet'
import { MarkerClusterGroup } from 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { getAttractionImage, getName, type Attraction, type Category, type Region } from './tourismApi'
import { addStylizedBasemap, BASHKORTOSTAN_BOUNDS } from './styledBasemap'

type TourismMapProps = {
  attractions: Attraction[]
  categories: Category[]
  regions: Pick<Region, 'id' | 'name'>[]
  regionId: string
  onRegionChange: (regionId: string) => void
}

const BASHKORTOSTAN_CENTER: L.LatLngExpression = [54.735, 56.0]
// The supplied SVG has no projection metadata, so it is registered to the
// approximate bounds of Bashkortostan for the custom regional basemap.
const REGION_VIEWBOX = { x: 53, y: 51.5, width: 1000, height: 1206 }
const CITY_NAMES = new Set(['Агидель', 'Кумертау', 'Межгорье', 'Нефтекамск', 'Октябрьский', 'Салават', 'Сибай', 'Стерлитамак', 'Уфа'])
const DECORATIVE_PATHS = new Set(['polyline2801', 'polyline2994', 'path13', 'path8483'])

function markerColor(category: string) {
  const value = category.toLocaleLowerCase('ru-RU')
  if (value.includes('истор') || value.includes('культур')) return 'terracotta'
  if (value.includes('актив') || value.includes('маршрут')) return 'blue'
  return 'forest'
}

function placeCountLabel(count: number) {
  const lastTwo = count % 100
  const last = count % 10
  const noun = lastTwo >= 11 && lastTwo <= 14
    ? 'мест'
    : last === 1
      ? 'место'
      : last >= 2 && last <= 4
        ? 'места'
        : 'мест'
  return `${count} ${noun}`
}

function makePopup(place: Attraction) {
  const wrapper = document.createElement('article')
  wrapper.className = 'tourism-map-popup'

  const imageUrl = getAttractionImage(place)
  if (imageUrl) {
    const image = document.createElement('img')
    image.src = imageUrl
    image.alt = place.name
    image.loading = 'lazy'
    wrapper.append(image)
  }

  const region = document.createElement('span')
  region.className = 'tourism-map-popup-region'
  region.textContent = getName(place.region) || 'Башкортостан'
  wrapper.append(region)

  const title = document.createElement('h3')
  title.textContent = place.name
  wrapper.append(title)

  const description = document.createElement('p')
  description.textContent = place.short_description
  wrapper.append(description)

  const link = document.createElement('a')
  link.href = `/places/${encodeURIComponent(place.slug)}`
  link.textContent = 'Открыть место'
  wrapper.append(link)
  return wrapper
}

function featureRegionId(key: string, regions: Pick<Region, 'id' | 'name'>[]) {
  const normalizedKey = key.trim().toLocaleLowerCase('ru-RU').replace(/\s+район$/u, '')
  return regions.find((region) => region.name.trim().toLocaleLowerCase('ru-RU').replace(/^(?:г\.\s*)|(?:\s+район)$/giu, '') === normalizedKey)?.id
}

function svgPointToLatLng(x: number, y: number) {
  const longitude = BASHKORTOSTAN_BOUNDS.getWest() + ((x - REGION_VIEWBOX.x) / REGION_VIEWBOX.width) * (BASHKORTOSTAN_BOUNDS.getEast() - BASHKORTOSTAN_BOUNDS.getWest())
  const latitude = BASHKORTOSTAN_BOUNDS.getNorth() - ((y - REGION_VIEWBOX.y) / REGION_VIEWBOX.height) * (BASHKORTOSTAN_BOUNDS.getNorth() - BASHKORTOSTAN_BOUNDS.getSouth())
  return L.latLng(latitude, longitude)
}

function fitRegionOverview(map: L.Map) {
  map.fitBounds(BASHKORTOSTAN_BOUNDS, { padding: [24, 24], animate: false })
  map.setZoom(Math.min(map.getMaxZoom(), map.getZoom() + 0.5), { animate: false })
}

function makeTerritoryLayers(map: L.Map, markup: string, regions: Pick<Region, 'id' | 'name'>[], onSelect: (key: string, regionId?: string) => void) {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const root = parsed.documentElement
  if (root.localName !== 'svg' || parsed.querySelector('parsererror')) throw new Error('Некорректная SVG-карта')
  root.querySelectorAll('script, foreignObject, iframe, object, embed, #rect7168').forEach((node) => node.remove())
  ;[root, ...root.querySelectorAll('*')].forEach((node) => {
    for (const attribute of [...node.attributes]) {
      if (/^on/i.test(attribute.name) || /javascript:/i.test(attribute.value) || (/^(?:xlink:)?href$/i.test(attribute.name) && !attribute.value.trim().startsWith('#'))) node.removeAttribute(attribute.name)
    }
  })

  const hiddenHolder = document.createElement('div')
  hiddenHolder.setAttribute('aria-hidden', 'true')
  hiddenHolder.style.cssText = 'position:absolute;left:-100000px;top:0;width:1000px;height:1206px;visibility:hidden;pointer-events:none;overflow:hidden'
  const liveSvg = document.importNode(root, true) as unknown as SVGSVGElement
  liveSvg.setAttribute('viewBox', `${REGION_VIEWBOX.x} ${REGION_VIEWBOX.y} ${REGION_VIEWBOX.width} ${REGION_VIEWBOX.height}`)
  liveSvg.style.cssText = 'width:1000px;height:1206px'
  hiddenHolder.append(liveSvg)
  map.getContainer().append(hiddenHolder)

  const layers: Array<{ key: string; regionId?: number; layer: L.Polygon }> = []
  try {
    const rootMatrix = liveSvg.getScreenCTM()?.inverse()
    if (!rootMatrix) throw new Error('SVG transform is unavailable')
    liveSvg.querySelectorAll<SVGPathElement>('path[id]').forEach((path) => {
      const key = path.id
      if (!key || DECORATIVE_PATHS.has(key)) return
      const length = path.getTotalLength()
      if (!Number.isFinite(length) || length <= 0) return
      const pathMatrix = path.getScreenCTM()
      if (!pathMatrix) return
      const steps = Math.max(12, Math.min(180, Math.ceil(length / 12)))
      const points = Array.from({ length: steps }, (_, index) => {
        const point = path.getPointAtLength((length * index) / steps)
        const local = new DOMPoint(point.x, point.y).matrixTransform(pathMatrix).matrixTransform(rootMatrix)
        return svgPointToLatLng(local.x, local.y)
      })
      const isCity = CITY_NAMES.has(key)
      const regionId = featureRegionId(key, regions)
      const polygon = L.polygon(points, {
        className: isCity ? 'territory-boundary territory-city' : 'territory-boundary territory-district',
        color: isCity ? '#fffefa' : '#fffefa',
        weight: isCity ? 1.2 : 1.5,
        opacity: 0.92,
        fillColor: isCity ? '#8f78bf' : '#6c9367',
        fillOpacity: 0.28,
        interactive: true,
      }).addTo(map)
      polygon.bindTooltip(isCity ? `г. ${key}` : `${key} район`, { sticky: true })
      polygon.on('click', () => onSelect(key, regionId == null ? undefined : String(regionId)))
      const pathElement = polygon.getElement()
      if (pathElement) {
        pathElement.setAttribute('role', 'button')
        pathElement.setAttribute('tabindex', '0')
        pathElement.setAttribute('aria-label', `${isCity ? `г. ${key}` : `${key} район`} — выбрать`)
        pathElement.addEventListener('keydown', (rawEvent) => {
          const event = rawEvent as KeyboardEvent
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            polygon.fire('click')
          }
        })
      }
      layers.push({ key, regionId, layer: polygon })
    })
  } finally {
    hiddenHolder.remove()
  }
  return layers
}

function TourismMap({ attractions, categories, regions, regionId, onRegionChange }: TourismMapProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clustersRef = useRef<MarkerClusterGroup | null>(null)
  const markerRefs = useRef(new Map<number, L.Marker>())
  const initialPointFocusRef = useRef(false)
  const territoryLayersRef = useRef<Array<{ key: string; regionId?: number; layer: L.Polygon }>>([])
  const onRegionChangeRef = useRef(onRegionChange)
  const selectedRegionIdRef = useRef(regionId)
  const selectedFeatureKeyRef = useRef('')
  const [mapError, setMapError] = useState('')
  const [selectedFeatureKey, setSelectedFeatureKey] = useState('')
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('all')

  useEffect(() => {
    onRegionChangeRef.current = onRegionChange
    selectedRegionIdRef.current = regionId
  }, [onRegionChange, regionId])

  useEffect(() => { selectedFeatureKeyRef.current = selectedFeatureKey }, [selectedFeatureKey])

  const mappedAttractions = useMemo(
    () => attractions.filter((place) => Number.isFinite(place.latitude) && Number.isFinite(place.longitude)),
    [attractions],
  )

  const visibleAttractions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru-RU')
    return mappedAttractions.filter((place) => {
      const matchesRegion = regionId === 'all' || place.region_id === Number(regionId)
      const matchesCategory = categoryId === 'all' || place.category_id === Number(categoryId)
      const haystack = `${place.name} ${place.short_description} ${getName(place.region)}`.toLocaleLowerCase('ru-RU')
      return matchesRegion && matchesCategory && (!query || haystack.includes(query))
    })
  }, [mappedAttractions, search, regionId, categoryId])

  useEffect(() => {
    const container = canvasRef.current
    if (!container || mapRef.current) return

    const map = L.map(container, {
      center: BASHKORTOSTAN_CENTER,
      zoom: 6,
      minZoom: 5,
      maxZoom: 17,
      zoomSnap: 0.25,
      scrollWheelZoom: false,
      zoomControl: false,
      maxBounds: BASHKORTOSTAN_BOUNDS.pad(0.25),
      maxBoundsViscosity: 0.82,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    map.attributionControl?.addAttribution('Авторская схема Башкортостана')
    const removeBasemap = addStylizedBasemap(map)
    const query = new URLSearchParams(window.location.search)
    const latitude = Number(query.get('lat'))
    const longitude = Number(query.get('lon'))
    const hasPoint = query.has('lat') && query.has('lon') && Number.isFinite(latitude) && Number.isFinite(longitude)
    const requestedPoint = hasPoint ? L.latLng(latitude, longitude) : null
    if (requestedPoint && BASHKORTOSTAN_BOUNDS.pad(0.25).contains(requestedPoint)) {
      initialPointFocusRef.current = true
      map.setView(requestedPoint, 10, { animate: false })
      L.marker(requestedPoint, {
        icon: L.divIcon({ className: 'atlas-focused-location', html: '<span></span>', iconSize: L.point(24, 32), iconAnchor: L.point(12, 30) }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 900,
      }).addTo(map)
    } else {
      fitRegionOverview(map)
    }

    const clusters = new MarkerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 46,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount()
        return L.divIcon({
          className: 'tourism-marker-cluster',
          html: `<span>${count}</span>`,
          iconSize: L.point(42, 42),
        })
      },
    })
    map.addLayer(clusters as unknown as L.Layer)
    mapRef.current = map
    clustersRef.current = clusters
    window.requestAnimationFrame(() => map.invalidateSize())

    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    const markers = markerRefs.current
    resizeObserver.observe(container)
    return () => {
      resizeObserver.disconnect()
      removeBasemap()
      map.remove()
      mapRef.current = null
      clustersRef.current = null
      markers.clear()
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    let cancelled = false
    fetch('/bashkortostan-regions.svg')
      .then((response) => {
        if (!response.ok) throw new Error('Карта территорий недоступна')
        return response.text()
      })
      .then((markup) => {
        if (cancelled) return
        setMapError('')
        territoryLayersRef.current.forEach(({ layer }) => layer.remove())
        territoryLayersRef.current = makeTerritoryLayers(map, markup, regions, (key, selectedId) => {
          setSelectedFeatureKey(key)
          if (selectedId) onRegionChangeRef.current(selectedId)
        })
        territoryLayersRef.current.forEach(({ layer, key, regionId: featureId }) => {
          const selected = key === selectedFeatureKeyRef.current || (selectedFeatureKeyRef.current === '' && featureId != null && String(featureId) === selectedRegionIdRef.current)
          layer.setStyle({
            fillOpacity: selected ? 0.72 : 0.28,
            weight: selected ? 2.5 : 1.3,
            color: selected ? '#385341' : '#fffefa',
          })
          layer.bringToBack()
        })
      })
      .catch(() => {
        if (!cancelled) setMapError('Не удалось загрузить границы районов')
      })
    return () => {
      cancelled = true
      territoryLayersRef.current.forEach(({ layer }) => layer.remove())
      territoryLayersRef.current = []
    }
  }, [regions])

  useEffect(() => {
    const map = mapRef.current
    territoryLayersRef.current.forEach(({ layer, key, regionId: featureId }) => {
      const selected = key === selectedFeatureKey || (selectedFeatureKey === '' && featureId != null && String(featureId) === regionId)
      layer.setStyle({
        fillOpacity: selected ? 0.72 : 0.28,
        weight: selected ? 2.5 : 1.3,
        color: selected ? '#385341' : '#fffefa',
      })
      if (selected) layer.bringToFront()
    })
    if (regionId === 'all' && map && !initialPointFocusRef.current) {
      fitRegionOverview(map)
    }
  }, [regionId, selectedFeatureKey])

  useEffect(() => {
    const map = mapRef.current
    const clusters = clustersRef.current
    if (!map || !clusters) return

    clusters.clearLayers()
    markerRefs.current.clear()
    const bounds = L.latLngBounds([])
    visibleAttractions.forEach((place) => {
      if (place.latitude == null || place.longitude == null) return
      const color = markerColor(getName(place.category))
      const marker = L.marker([place.latitude, place.longitude], {
        icon: L.divIcon({
          className: `tourism-marker tourism-marker-${color}`,
          html: '<span></span>',
          iconSize: L.point(28, 36),
          iconAnchor: L.point(14, 34),
          tooltipAnchor: L.point(0, -30),
        }),
        title: place.name,
        alt: place.name,
      })
        .bindTooltip(place.name, { direction: 'top', opacity: 1, sticky: true })
        .bindPopup(makePopup(place), { minWidth: 210, maxWidth: 250 })
      clusters.addLayer(marker)
      markerRefs.current.set(place.id, marker)
      bounds.extend([place.latitude, place.longitude])
    })

    if (visibleAttractions.length > 0 && initialPointFocusRef.current && regionId === 'all') {
      initialPointFocusRef.current = false
    } else if (visibleAttractions.length > 0 && regionId !== 'all') {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 9, animate: false })
    }
  }, [visibleAttractions, regionId])

  const focusPlace = (place: Attraction) => {
    if (place.latitude == null || place.longitude == null) return
    const map = mapRef.current
    const marker = markerRefs.current.get(place.id)
    const clusters = clustersRef.current
    if (!map || !marker || !clusters) return
    const zoom = Math.max(map.getZoom(), 10)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      map.setView([place.latitude, place.longitude], zoom)
      clusters.zoomToShowLayer(marker, () => marker.openPopup())
      return
    }
    map.flyTo([place.latitude, place.longitude], zoom, { duration: 0.6 })
    window.setTimeout(() => clusters.zoomToShowLayer(marker, () => marker.openPopup()), 650)
  }

  return (
    <section className="tourism-map-section" id="district-map">
      <div className="tourism-map-heading">
        <div>
          <span className="section-label">02 — ИССЛЕДУЙ РЕГИОН</span>
          <h2>Башкортостан <em>на одной карте</em></h2>
          <p>Выберите район или город, найдите достопримечательности и изучайте регион, не переключаясь между картами.</p>
        </div>
        <div className="tourism-map-heading-meta">
          <span className="tourism-map-count"><MapPin size={15} />{placeCountLabel(visibleAttractions.length)}</span>
          <span className="territory-map-total">54 района · 9 городов</span>
          <span className="territory-map-legend"><i className="legend-district" /> Районы <i className="legend-city" /> Города</span>
        </div>
      </div>

      <div className="tourism-map-layout">
        <aside className="tourism-map-sidebar" aria-label="Список мест и фильтры карты">
          <label className="tourism-map-search">
            <Search size={17} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Найти место на карте" />
          </label>
          <label className="tourism-map-filter">Район или город
            <select value={regionId} onChange={(event) => { setSelectedFeatureKey(''); onRegionChange(event.target.value) }}>
              <option value="all">Вся республика</option>
              {regions.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
            </select>
          </label>
          {selectedFeatureKey && <div className="territory-selected" aria-live="polite">На карте выбрано: <strong>{CITY_NAMES.has(selectedFeatureKey) ? `г. ${selectedFeatureKey}` : `${selectedFeatureKey} район`}</strong></div>}
          <label className="tourism-map-filter">Категория
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="all">Все категории</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <div className="tourism-map-list" aria-live="polite">
            {visibleAttractions.length === 0 ? (
              <p className="tourism-map-empty">Места с координатами не найдены. Попробуйте изменить фильтры.</p>
            ) : visibleAttractions.map((place) => {
              const image = getAttractionImage(place)
              return (
                <button className="tourism-map-place" type="button" key={place.id} onClick={() => focusPlace(place)}>
                  {image ? <img src={image} alt="" loading="lazy" /> : <span className="tourism-map-place-icon"><MapPin size={17} /></span>}
                  <span className="tourism-map-place-copy">
                    <strong>{place.name}</strong>
                    <small>{getName(place.region)}</small>
                  </span>
                  <MapPin size={15} />
                </button>
              )
            })}
          </div>
          <a className="tourism-map-suggest" href="/suggest-place"><LocateFixed size={15} /> Добавить точку</a>
        </aside>
        <div className="tourism-map-canvas" ref={canvasRef} role="application" aria-label="Интерактивная карта районов, городов и туристических мест Башкортостана">
          {mapError && <div className="territory-map-error" role="status">{mapError}. Туристические метки остаются доступны.</div>}
        </div>
      </div>
    </section>
  )
}

export { TourismMap }
