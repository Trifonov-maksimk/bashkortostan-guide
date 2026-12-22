import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, MapPin, Search } from 'lucide-react'
import * as L from 'leaflet'
import { MarkerClusterGroup } from 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { getAttractionImage, getName, type Attraction, type Category, type Region } from './tourismApi'
import { addOsmBasemap, BASHKORTOSTAN_BOUNDS, OSM_CREDIT, PLACE_ZOOM } from './osmBasemap'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { Travel } from './traveler'

type TourismMapProps = {
  travel?: Travel
  attractions: Attraction[]
  categories: Category[]
  regions: Region[]
  regionId: string
  onRegionChange: (regionId: string) => void
}

const BASHKORTOSTAN_CENTER: L.LatLngExpression = [54.735, 56.0]
const MAP_LIMITS = BASHKORTOSTAN_BOUNDS.pad(0.25)
type Boundaries = FeatureCollection<Polygon | MultiPolygon, { key: string; center?: [number, number] }>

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

function fitRegionOverview(map: L.Map) {
  map.fitBounds(BASHKORTOSTAN_BOUNDS, { padding: [24, 24], animate: false })
}

function showTerritory(map: L.Map, layer: L.Polygon, isCity: boolean) {
  map.flyToBounds(layer.getBounds(), { padding: [30, 30], maxZoom: isCity ? 14 : 11, duration: 0.8 })
}

function TourismMap({ attractions, categories, regions, regionId, onRegionChange, travel }: TourismMapProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clustersRef = useRef<MarkerClusterGroup | null>(null)
  const markerRefs = useRef(new Map<number, L.Marker>())
  const initialPointFocusRef = useRef<L.LatLng | null>(null)
  const territories = useRef(new Map<string, L.Polygon>())
  const visitedRegions = useRef<number[]>([])
  const onRegionChangeRef = useRef(onRegionChange)
  const selectedRegionIdRef = useRef(regionId)
  const [mapError, setMapError] = useState('')
  const selectedRegion = regions.find(region => String(region.id) === regionId)
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('all')

  useEffect(() => {
    onRegionChangeRef.current = onRegionChange
    selectedRegionIdRef.current = regionId
  }, [onRegionChange, regionId])

  const mappedAttractions = useMemo(
    () => attractions.filter(({ latitude, longitude }) =>
      latitude != null && longitude != null && Number.isFinite(latitude) && Number.isFinite(longitude)
      && MAP_LIMITS.contains([latitude, longitude])),
    [attractions],
  )

  const visibleAttractions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru-RU')
    return mappedAttractions.filter((place) => {
      const matchesRegion = regionId === 'all' || place.region_id === Number(regionId) || place.region.parent_id === Number(regionId)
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
      maxBounds: MAP_LIMITS,
      maxBoundsViscosity: 0.82,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    const query = new URLSearchParams(window.location.search)
    const latitude = Number(query.get('lat'))
    const longitude = Number(query.get('lon'))
    const hasPoint = query.has('lat') && query.has('lon') && Number.isFinite(latitude) && Number.isFinite(longitude)
    const requestedPoint = hasPoint ? L.latLng(latitude, longitude) : null
    if (requestedPoint && MAP_LIMITS.contains(requestedPoint)) {
      initialPointFocusRef.current = requestedPoint
      map.setView(requestedPoint, PLACE_ZOOM, { animate: false })
      L.marker(requestedPoint, {
        icon: L.divIcon({ className: 'atlas-focused-location', html: '<span></span>', iconSize: L.point(24, 32), iconAnchor: L.point(12, 12) }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 900,
      }).addTo(map)
    } else {
      fitRegionOverview(map)
    }

    const removeBasemap = addOsmBasemap(map, () => {
      map.closePopup()
      const layer = territories.current.get(selectedRegionIdRef.current)
      if (layer) map.fitBounds(layer.getBounds(), { padding: [30, 30] })
      else if (requestedPoint && MAP_LIMITS.contains(requestedPoint)) map.setView(requestedPoint, PLACE_ZOOM)
      else fitRegionOverview(map)
    })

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
    if (!regions.length) return
    const controller = new AbortController()
    const polygons = territories.current
    const byKey = new Map(regions.filter(r => r.map_key).map(r => [r.map_key, r]))
    const overlays = L.layerGroup().addTo(map)
    fetch('/bashkortostan-boundaries.geojson', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Карта территорий недоступна')
        return response.json() as Promise<Boundaries>
      })
      .then((data) => {
        if (controller.signal.aborted) return
        const boundaries = L.geoJSON(data, {
          attribution: OSM_CREDIT,
          filter: feature => byKey.has(feature.properties.key),
          style: feature => ({
            className: 'territory-boundary ' + (byKey.get(feature?.properties.key)?.region_type === 'город'
              ? 'territory-city' : 'territory-district'),
            smoothFactor: 0.5,
          }),
          onEachFeature: (feature, layer) => {
            if (!(layer instanceof L.Polygon)) return
            const region = byKey.get(feature.properties.key)
            if (!region) return
            const id = String(region.id)
            const isCity = region.region_type === 'город'
            polygons.set(id, layer)
            const select = () => {
              onRegionChangeRef.current(id)
              showTerritory(map, layer, isCity)
            }
            layer.on('click', select)
            layer.on('add', () => {
              const path = layer.getElement()
              if (!path) return
              path.setAttribute('data-region-key', feature.properties.key)
              path.classList.toggle('is-visited', visitedRegions.current.includes(region.id))
              path.setAttribute('role', 'button')
              path.setAttribute('tabindex', '0')
              path.setAttribute('aria-label', region.name + ' — выбрать')
              path.classList.toggle('is-selected', id === selectedRegionIdRef.current)
              path.addEventListener('keydown', event => {
                const { key } = event as KeyboardEvent
                if (key === 'Enter' || key === ' ') {
                  event.preventDefault()
                  event.stopPropagation()
                  select()
                }
              })
            })
            const center = feature.properties.center
            if (isCity && center) {
              const label = document.createElement('span')
              label.className = 'atlas-city-name'
              label.textContent = region.map_key ?? region.name
              L.marker(L.GeoJSON.coordsToLatLng(center), {
                interactive: false, keyboard: false,
                icon: L.divIcon({ className: 'atlas-city-label', html: label, iconSize: [1, 1] }),
              }).addTo(overlays)
            }
          },
        })
        boundaries.addTo(overlays)
        setMapError('')
        const active = polygons.get(selectedRegionIdRef.current)
        if (active) map.fitBounds(active.getBounds(), { padding: [30, 30] })
      })
      .catch(() => {
        if (!controller.signal.aborted) setMapError('Не удалось загрузить границы районов')
      })
    return () => {
      controller.abort()
      overlays.remove()
      polygons.clear()
    }
  }, [regions])

  useEffect(() => {
    visitedRegions.current = travel?.passport?.regions ?? []
    for (const [id, layer] of territories.current) {
      layer.getElement()?.classList.toggle('is-selected', id === regionId)
      layer.getElement()?.classList.toggle('is-visited', visitedRegions.current.includes(Number(id)))
    }
  }, [regionId, travel])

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
      const color = travel ? travel.visited.includes(place.id) ? 'visited'
        : travel.wanted.includes(place.id) ? 'wanted' : 'unseen' : markerColor(getName(place.category))
      const favorite = travel?.favorites.includes(place.id)
      const tooltip = document.createElement('span')
      tooltip.textContent = place.name
      const marker = L.marker([place.latitude, place.longitude], {
        icon: L.divIcon({
          className: `tourism-marker tourism-marker-${color}${favorite ? ' is-favorite' : ''}`,
          html: '<span></span>',
          iconSize: L.point(28, 36),
          iconAnchor: L.point(14, 29),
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
    } else if (visibleAttractions.length > 0 && regionId !== 'all' && !territories.current.has(regionId)) {
      map.flyToBounds(bounds, { padding: [36, 36], maxZoom: 9, duration: 1.6, easeLinearity: 0.12 })
    }
  }, [visibleAttractions, regionId, travel])

  const focusPlace = (place: Attraction) => {
    if (place.latitude == null || place.longitude == null) return
    const map = mapRef.current
    const marker = markerRefs.current.get(place.id)
    const clusters = clustersRef.current
    if (!map || !marker || !clusters) return
    // Open independently of marker clustering, including overlapping coordinates.
    const point = marker.getLatLng()
    const zoom = Math.max(map.getZoom(), PLACE_ZOOM)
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
    const map = mapRef.current
    if (!map) return
    const territory = territories.current.get(nextRegionId)
    if (nextRegionId === 'all') fitRegionOverview(map)
    else if (territory) showTerritory(map, territory, regions.find(r => String(r.id) === nextRegionId)?.region_type === 'город')
  }

  return (
    <section className="tourism-map-section" id="places-map">
      <div className="tourism-map-heading">
        <div>
          {travel ? <p>Зелёным залиты посещённые территории. Сердечком отмечено избранное.</p> : <>
            <span className="section-label">02 — ИССЛЕДУЙ РЕГИОН</span>
            <h2>Места <em>на карте</em></h2>
            <p>Выберите район или город на карте, чтобы увидеть его достопримечательности.</p>
          </>}
        </div>
        <div className="tourism-map-heading-meta">
          <span className="tourism-map-count"><MapPin size={15} />{placeCountLabel(visibleAttractions.length)}</span>
          <span className="territory-map-total">Районы · {regions.filter(r => r.region_type === 'район').length} / Города · {regions.filter(r => r.region_type === 'город').length}</span>
          {!travel && <span className="territory-map-legend"><i className="legend-district" /> Районы <i className="legend-city" /> Города</span>}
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
          {selectedRegion && <a className="inline-link" href={`/regions/${regionId}`}>Открыть территорию ↗</a>}
          {selectedRegion && <div className="territory-selected" aria-live="polite">На карте выбрано: <strong>{selectedRegion.name}</strong></div>}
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
                    <small>{getName(place.region)}{travel && (travel.visited.includes(place.id) ? ' · Посещено'
                      : travel.wanted.includes(place.id) ? ' · В планах' : ' · Не посещено')}{travel?.favorites.includes(place.id) && ' ♥'}</small>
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
