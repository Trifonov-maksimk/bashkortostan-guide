import { useEffect, useMemo, useRef, useState } from 'react'
import { LocateFixed, MapPin, Search } from 'lucide-react'
import * as L from 'leaflet'
import { MarkerClusterGroup } from 'leaflet.markercluster'
import { RegionSvgFilter } from './RegionSvgFilter'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { getAttractionImage, getName, type Attraction, type Category, type Region } from './tourismApi'

type TourismMapProps = {
  attractions: Attraction[]
  categories: Category[]
  regions: Pick<Region, 'id' | 'name'>[]
  regionId: string
  onRegionChange: (regionId: string) => void
}

const BASHKORTOSTAN_CENTER: L.LatLngExpression = [54.735, 56.0]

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

function TourismMap({ attractions, categories, regions, regionId, onRegionChange }: TourismMapProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const clustersRef = useRef<MarkerClusterGroup | null>(null)
  const markerRefs = useRef(new Map<number, L.Marker>())
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('all')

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
      scrollWheelZoom: false,
      zoomControl: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      minZoom: 5,
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)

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
      map.remove()
      mapRef.current = null
      clustersRef.current = null
      markers.clear()
    }
  }, [])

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

    if (visibleAttractions.length > 0 && (regionId !== 'all' || !map.getBounds().contains(bounds))) {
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
    <section className="tourism-map-section" id="tourism-map">
      <div className="tourism-map-heading">
        <div>
          <span className="section-label">МЕСТА НА КАРТЕ</span>
          <h2>Башкортостан — <em>ближе, чем кажется</em></h2>
          <p>Найдите достопримечательности рядом и постройте свой маршрут по региону.</p>
        </div>
        <span className="tourism-map-count"><MapPin size={15} />{placeCountLabel(visibleAttractions.length)}</span>
      </div>

      <div className="tourism-map-layout">
        <aside className="tourism-map-sidebar" aria-label="Список мест и фильтры карты">
          <label className="tourism-map-search">
            <Search size={17} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Найти место на карте" />
          </label>
          <label className="tourism-map-filter">Район или город
            <select value={regionId} onChange={(event) => onRegionChange(event.target.value)}>
              <option value="all">Вся республика</option>
              {regions.map((region) => <option key={region.id} value={region.id}>{region.name}</option>)}
            </select>
          </label>
          <RegionSvgFilter
            regions={regions}
            selectedRegionId={regionId === 'all' ? '' : regionId}
            onSelect={(id) => onRegionChange(id || 'all')}
          />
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
        <div className="tourism-map-canvas" ref={canvasRef} role="application" aria-label="Карта туристических мест Башкортостана" />
      </div>
    </section>
  )
}

export { TourismMap }
