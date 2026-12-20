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
  regions: Region[]
  regionId: string
  onRegionChange: (regionId: string) => void
}

const BASHKORTOSTAN_CENTER: L.LatLngExpression = [54.735, 56.0]
const MAP_LIMITS = BASHKORTOSTAN_BOUNDS.pad(0.25)
// The supplied SVG has no projection metadata, so it is registered to the
// approximate bounds of Bashkortostan for the custom regional basemap.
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
    image.referrerPolicy = "no-referrer"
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

function featureRegionId(key: string, regions: Region[]) {
  return regions.find(region => region.map_key === key)?.id
}

function svgPointToLatLng(svg: SVGSVGElement, x: number, y: number, map: L.Map) {
  const viewBox = svg.viewBox.baseVal
  if (!viewBox.width || !viewBox.height) return null
  const northWest = map.project(BASHKORTOSTAN_BOUNDS.getNorthWest(), 0)
  const southEast = map.project(BASHKORTOSTAN_BOUNDS.getSouthEast(), 0)
  const projected = L.point(
    northWest.x + ((x - viewBox.x) / viewBox.width) * (southEast.x - northWest.x),
    northWest.y + ((y - viewBox.y) / viewBox.height) * (southEast.y - northWest.y),
  )
  return map.unproject(projected, 0)
}

function pathToSvgPoint(svg: SVGSVGElement, path: SVGPathElement, x: number, y: number) {
  const screenToSvg = svg.getScreenCTM()?.inverse()
  const pathToScreen = path.getScreenCTM()
  if (!screenToSvg || !pathToScreen) return null
  const point = new DOMPoint(x, y).matrixTransform(screenToSvg.multiply(pathToScreen))
  return { x: point.x, y: point.y }
}

function territoryBounds(svg: SVGSVGElement, path: SVGPathElement, map: L.Map) {
  const box = path.getBBox()
  const corners = [
    [box.x, box.y], [box.x + box.width, box.y],
    [box.x, box.y + box.height], [box.x + box.width, box.y + box.height],
  ]
  const points = corners.flatMap(([x, y]) => {
    const point = pathToSvgPoint(svg, path, x, y)
    const latLng = point && svgPointToLatLng(svg, point.x, point.y, map)
    return latLng ? [latLng] : []
  })
  return points.length ? L.latLngBounds(points) : null
}

function flyToTerritory(map: L.Map, bounds: L.LatLngBounds, isCity: boolean) {
  map.flyToBounds(bounds, {
    padding: [30, 30],
    maxZoom: isCity ? 14 : 11,
    duration: 1.6,
    easeLinearity: 0.12,
  })
}

function makeCityLabels(svg: SVGSVGElement, map: L.Map) {
  const layer = L.layerGroup()
  svg.querySelectorAll<SVGPathElement>('path.territory-city').forEach((path) => {
    const key = path.getAttribute('data-region-key')
    if (!path || !key) return
    const box = path.getBBox()
    const center = pathToSvgPoint(svg, path, box.x + box.width / 2, box.y + box.height / 2)
    const position = center && svgPointToLatLng(svg, center.x, center.y, map)
    if (!position) return
    const label = document.createElement('span')
    label.className = 'atlas-city-name'
    label.textContent = key
    L.marker(position, {
      pane: 'markerPane',
      interactive: false,
      keyboard: false,
      zIndexOffset: 200,
      icon: L.divIcon({ className: 'atlas-city-label', html: label, iconSize: L.point(1, 1), iconAnchor: L.point(0, 0) }),
    }).addTo(layer)
  })
  return layer
}

function syncSelectedTerritory(svg: SVGSVGElement, selectedKey: string, selectedRegionId: string, regions: Region[]) {
  svg.querySelectorAll<SVGPathElement>('[data-region-key]').forEach((path) => {
    const key = path.getAttribute('data-region-key') ?? ''
    const mappedRegionId = featureRegionId(key, regions)
    const selected = key === selectedKey || (selectedKey === '' && mappedRegionId != null && String(mappedRegionId) === selectedRegionId)
    path.classList.toggle('is-selected', selected)
  })
}

function fitRegionOverview(map: L.Map) {
  map.fitBounds(BASHKORTOSTAN_BOUNDS, { padding: [24, 24], animate: false })
  map.setZoom(Math.min(map.getMaxZoom(), map.getZoom() + 0.25), { animate: false })
}

function makeTerritoryOverlay(markup: string, regions: Region[], map: L.Map, onSelect: (key: string, regionId?: string, bounds?: L.LatLngBounds, isCity?: boolean) => void) {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const root = parsed.documentElement
  if (root.localName !== 'svg' || parsed.querySelector('parsererror')) throw new Error('Некорректная SVG-карта')
  root.querySelectorAll('script, foreignObject, iframe, object, embed, #rect7168').forEach((node) => node.remove())
  ;[root, ...root.querySelectorAll('*')].forEach((node) => {
    for (const attribute of [...node.attributes]) {
      if (/^on/i.test(attribute.name) || /javascript:/i.test(attribute.value) || (/^(?:xlink:)?href$/i.test(attribute.name) && !attribute.value.trim().startsWith('#'))) node.removeAttribute(attribute.name)
    }
  })

  root.removeAttribute('width')
  root.removeAttribute('height')
  root.setAttribute('preserveAspectRatio', 'none')
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', 'Интерактивная карта районов и городов Башкортостана')
  root.querySelectorAll<SVGPathElement>('path[id]').forEach((path) => {
    const key = path.id
    if (!key || DECORATIVE_PATHS.has(key)) return
    const isCity = CITY_NAMES.has(key)
    path.classList.add('territory-boundary', isCity ? 'territory-city' : 'territory-district')
    path.setAttribute('data-region-key', key)
    path.setAttribute('data-region-type', isCity ? 'город' : 'район')
    path.setAttribute('role', 'button')
    path.setAttribute('tabindex', '0')
    path.setAttribute('focusable', 'true')
    path.setAttribute('aria-label', `${isCity ? `г. ${key}` : `${key} район`} — выбрать`)
  })
  const findFeature = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<SVGPathElement>('[data-region-key]') : null
  const svg = document.importNode(root, true) as unknown as SVGSVGElement
  svg.addEventListener('pointerover', (event) => findFeature(event.target)?.classList.add('is-hovered'))
  svg.addEventListener('pointerout', (event) => {
    const current = findFeature(event.target)
    const next = findFeature((event as PointerEvent).relatedTarget)
    if (current && current !== next) current.classList.remove('is-hovered')
  })
  svg.addEventListener('click', (event) => {
    const path = findFeature(event.target)
    const key = path?.getAttribute('data-region-key')
    if (!path || !key) return
    event.stopPropagation()
    const regionId = featureRegionId(key, regions)
    onSelect(key, regionId == null ? undefined : String(regionId), territoryBounds(svg, path, map) ?? undefined, path.getAttribute('data-region-type') === 'город')
  })
  svg.addEventListener('keydown', (event) => {
    const keyboardEvent = event as KeyboardEvent
    const path = findFeature(event.target)
    const key = path?.getAttribute('data-region-key')
    if (!path || !key || (keyboardEvent.key !== 'Enter' && keyboardEvent.key !== ' ')) return
    keyboardEvent.preventDefault()
    const regionId = featureRegionId(key, regions)
    onSelect(key, regionId == null ? undefined : String(regionId), territoryBounds(svg, path, map) ?? undefined, path.getAttribute('data-region-type') === 'город')
  })
  const layer = L.svgOverlay(svg, BASHKORTOSTAN_BOUNDS, {
    interactive: true,
    className: 'territory-svg-overlay',
  })
  return { layer, svg }
}

function TourismMap({ attractions, categories, regions, regionId, onRegionChange }: TourismMapProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clustersRef = useRef<MarkerClusterGroup | null>(null)
  const markerRefs = useRef(new Map<number, L.Marker>())
  const initialPointFocusRef = useRef<L.LatLng | null>(null)
  const territoryLayerRef = useRef<L.SVGOverlay | null>(null)
  const territorySvgRef = useRef<SVGSVGElement | null>(null)
  const cityLabelsRef = useRef<L.LayerGroup | null>(null)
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
    () => attractions.filter(({ latitude, longitude }) =>
      latitude != null && longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude)
      && MAP_LIMITS.contains([latitude, longitude])),
    [attractions],
  )

  const visibleAttractions = useMemo(() => {
    if (selectedFeatureKey && !featureRegionId(selectedFeatureKey, regions)) return []
    const query = search.trim().toLocaleLowerCase('ru-RU')
    return mappedAttractions.filter((place) => {
      const matchesRegion = regionId === 'all' || place.region_id === Number(regionId) || place.region.parent_id === Number(regionId)
      const matchesCategory = categoryId === 'all' || place.category_id === Number(categoryId)
      const haystack = `${place.name} ${place.short_description} ${getName(place.region)}`.toLocaleLowerCase('ru-RU')
      return matchesRegion && matchesCategory && (!query || haystack.includes(query))
    })
  }, [mappedAttractions, search, regionId, categoryId, selectedFeatureKey, regions])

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
      maxBounds: MAP_LIMITS,
      maxBoundsViscosity: 0.82,
      attributionControl: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    const removeBasemap = addStylizedBasemap(map)
    const query = new URLSearchParams(window.location.search)
    const latitude = Number(query.get('lat'))
    const longitude = Number(query.get('lon'))
    const hasPoint = query.has('lat') && query.has('lon') && Number.isFinite(latitude) && Number.isFinite(longitude)
    const requestedPoint = hasPoint ? L.latLng(latitude, longitude) : null
    if (requestedPoint && MAP_LIMITS.contains(requestedPoint)) {
      initialPointFocusRef.current = requestedPoint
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
    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize())

    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    const markers = markerRefs.current
    resizeObserver.observe(container)
    return () => {
      window.cancelAnimationFrame(resizeFrame)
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
        territoryLayerRef.current?.remove()
        const territory = makeTerritoryOverlay(markup, regions, map, (key, selectedId, bounds, isCity) => {
          setSelectedFeatureKey(key)
          onRegionChangeRef.current(selectedId ?? 'all')
          if (bounds) flyToTerritory(map, bounds, Boolean(isCity))
        })
        territoryLayerRef.current = territory.layer
        territorySvgRef.current = territory.svg
        territoryLayerRef.current.addTo(map)
        cityLabelsRef.current?.remove()
        cityLabelsRef.current = makeCityLabels(territory.svg, map).addTo(map)
        syncSelectedTerritory(territory.svg, selectedFeatureKeyRef.current, selectedRegionIdRef.current, regions)
      })
      .catch(() => {
        if (!cancelled) setMapError('Не удалось загрузить границы районов')
      })
    return () => {
      cancelled = true
      territoryLayerRef.current?.remove()
      territoryLayerRef.current = null
      territorySvgRef.current = null
      cityLabelsRef.current?.remove()
      cityLabelsRef.current = null
    }
  }, [regions])

  useEffect(() => {
    const map = mapRef.current
    if (territorySvgRef.current) syncSelectedTerritory(territorySvgRef.current, selectedFeatureKey, regionId, regions)
    if (regionId === 'all' && map && !initialPointFocusRef.current) {
      fitRegionOverview(map)
    }
  }, [regionId, selectedFeatureKey, regions])

  useEffect(() => {
    const map = mapRef.current
    const clusters = clustersRef.current
    if (!map || !clusters) return

    map.closePopup()
    clusters.clearLayers()
    markerRefs.current.clear()
    const bounds = L.latLngBounds([])
    visibleAttractions.forEach((place) => {
      if (place.latitude == null || place.longitude == null) return
      const color = markerColor(getName(place.category))
      const tooltip = document.createElement('span')
      tooltip.textContent = place.name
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
        .bindTooltip(tooltip, { direction: 'top', opacity: 1, sticky: true })
        .bindPopup(makePopup(place), { minWidth: 210, maxWidth: 250 })
      clusters.addLayer(marker)
      markerRefs.current.set(place.id, marker)
      bounds.extend([place.latitude, place.longitude])
    })

    if (visibleAttractions.length > 0 && initialPointFocusRef.current && regionId === 'all') {
      const point = initialPointFocusRef.current
      initialPointFocusRef.current = null
      const place = visibleAttractions.find(item => item.latitude === point.lat && item.longitude === point.lng)
      if (place) {
        map.openPopup(makePopup(place), point, {
          minWidth: 165, maxWidth: Math.min(250, map.getSize().x - 70),
          offset: L.point(0, -28), autoPanPadding: L.point(16, 16),
        })
      }
      if (location.hash === '#district-map') {
        map.getContainer().scrollIntoView({ block: 'center', behavior: 'instant' })
      }
    } else if (visibleAttractions.length > 0 && regionId !== 'all' && selectedFeatureKey === '') {
      map.flyToBounds(bounds, { padding: [36, 36], maxZoom: 9, duration: 1.6, easeLinearity: 0.12 })
    }
  }, [visibleAttractions, regionId, selectedFeatureKey])

  const focusPlace = (place: Attraction) => {
    if (place.latitude == null || place.longitude == null) return
    const map = mapRef.current
    const marker = markerRefs.current.get(place.id)
    const clusters = clustersRef.current
    if (!map || !marker || !clusters) return
    // Open independently of marker clustering, including overlapping coordinates.
    const point = marker.getLatLng()
    const zoom = Math.max(map.getZoom(), 10)
    map.stop()
    map.setView(point, zoom, { animate: false })
    map.openPopup(makePopup(place), point, {
      minWidth: 180, maxWidth: 250, offset: L.point(0, -28), autoPanPadding: L.point(16, 16),
    })
    const box = map.getContainer().getBoundingClientRect()
    if (box.top < 0 || box.bottom > window.innerHeight) {
      map.getContainer().scrollIntoView({ block: 'center' })
    }
  }

  const selectRegion = (nextRegionId: string) => {
    onRegionChange(nextRegionId)
    if (nextRegionId === 'all') {
      setSelectedFeatureKey('')
      return
    }

    const map = mapRef.current
    const svg = territorySvgRef.current
    const selectedPath = svg && [...svg.querySelectorAll<SVGPathElement>('[data-region-key]')]
      .find((path) => String(featureRegionId(path.getAttribute('data-region-key') ?? '', regions)) === nextRegionId)
    if (!map || !svg || !selectedPath) {
      setSelectedFeatureKey('')
      return
    }
    setSelectedFeatureKey(selectedPath.getAttribute('data-region-key') ?? '')
    const bounds = territoryBounds(svg, selectedPath, map)
    if (bounds) flyToTerritory(map, bounds, selectedPath.getAttribute('data-region-type') === 'город')
  }

  return (
    <section className="tourism-map-section" id="places-map">
      <div className="tourism-map-heading">
        <div>
          <span className="section-label">02 — ИССЛЕДУЙ РЕГИОН</span>
          <h2>Места <em>на карте</em></h2>
          <p>На схеме показаны места с координатами. Границы и дороги приблизительны.</p>
        </div>
        <div className="tourism-map-heading-meta">
          <span className="tourism-map-count"><MapPin size={15} />{placeCountLabel(visibleAttractions.length)}</span>
          <span className="territory-map-total">Районы · {regions.filter(r => r.region_type === 'район').length} / Города · {regions.filter(r => r.region_type === 'город').length}</span>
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
            <select value={regionId} onChange={(event) => selectRegion(event.target.value)}>
              <option value="all">Вся республика</option>
              {regions.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
            </select>
          </label>
          {selectedFeatureKey && !featureRegionId(selectedFeatureKey, regions) &&
            <button className="category" onClick={() => selectRegion('all')}>Сбросить выбор территории</button>}
          {regionId !== 'all' && <a className="inline-link" href={`/regions/${regionId}`}>Открыть территорию ↗</a>}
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
                  {image ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="tourism-map-place-icon"><MapPin size={17} /></span>}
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
          <div className="tourism-map-credit">Авторская схема Башкортостана</div>
        </div>
      </div>
    </section>
  )
}

export { TourismMap }
