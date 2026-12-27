import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addOsmBasemap, BASHKORTOSTAN_BOUNDS, OSM_CREDIT } from './osmBasemap'
import { distance, type Directions, type Point, type Visit } from './trips'

type Props = {
  visits: Pick<Visit, 'name' | 'point' | 'access'>[]
  result: Directions | null
  offline?: boolean
  current?: Point
  follow?: boolean
  track?: Point[][]
  fitTrack?: boolean
  onPick?: (point: Point) => void
}

export function TripMap({ visits, result, onPick, offline, current, follow, track, fitTrack }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const boundsRef = useRef(BASHKORTOSTAN_BOUNDS)

  useEffect(() => {
    const element = container.current
    if (!element) return
    const map = L.map(element, {
      minZoom: 5, maxZoom: 18, zoomControl: false, scrollWheelZoom: false,
      maxBounds: BASHKORTOSTAN_BOUNDS.pad(0.25),
    })
    mapRef.current = map
    const fit = () => map.fitBounds(boundsRef.current, { padding: [48, 60], maxZoom: 15, animate: false })
    fit()
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    const removeBase = offline ? undefined : addOsmBasemap(map, fit, 'Показать весь маршрут')
    if (offline) {
      map.attributionControl.setPrefix(false)
      L.control.scale({ imperial: false }).addTo(map)
    }
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
      fit()
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      removeBase?.()
      map.remove()
      mapRef.current = null
    }
  }, [offline])

  useEffect(() => {
    const map = mapRef.current
    // Keep Leaflet's runtime classes when switching point selection on or off.
    map?.getContainer().classList.toggle('picking', !!onPick)
    if (!map || !onPick) return
    const pick = (e: L.LeafletMouseEvent) => {
      onPick({ latitude: +e.latlng.lat.toFixed(6), longitude: +e.latlng.lng.toFixed(6) })
    }
    map.on('click', pick)
    return () => { map.off('click', pick) }
  }, [onPick, offline])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const layers = L.layerGroup().addTo(map)
    const bounds = L.latLngBounds([])
    if (result) {
      const path = result.route.geometry.coordinates.map(([lon, lat]) => L.latLng(lat, lon))
      bounds.extend(L.latLngBounds(path))
      L.polyline(path, { color: '#fffdf5', weight: 9, interactive: false, opacity: .95 }).addTo(layers)
      L.polyline(path, { color: '#125f51', weight: 5, opacity: 1, interactive: false,
        className: 'trip-road', attribution: OSM_CREDIT }).addTo(layers)
    }
    visits.forEach(({ name, point, access }, i) => {
      if (!point) return
      const position = L.latLng(point.latitude, point.longitude)
      bounds.extend(position)
      const label = document.createElement('strong')
      label.textContent = (i + 1) + '. ' + name
      if (access) label.append(' · ' + access)
      const waypoint = result?.waypoints[i]
      if (waypoint && waypoint.distance > 75) {
        const [lng, lat] = waypoint.location
        const end = L.latLng(lat, lng)
        L.circleMarker(end, { radius: 5, color: '#fff', weight: 2, fillColor: '#ac542b', fillOpacity: 1 })
          .bindTooltip('Точка на дороге · до места ' + distance(waypoint.distance) + ' по прямой').addTo(layers)
        label.append(' · до дороги ' + distance(waypoint.distance))
      }
      const icon = L.divIcon({ className: 'trip-pin', html: String(i + 1), iconSize: [32, 32], iconAnchor: [16, 16] })
      L.marker(position, { icon, title: label.textContent, alt: name }).bindPopup(label).addTo(layers)
    })
    if (fitTrack) {
      for (const segment of track ?? []) {
        for (const p of segment) bounds.extend(L.latLng(p.latitude,p.longitude))
      }
    }
    const next = bounds.isValid() ? bounds : BASHKORTOSTAN_BOUNDS
    if (!boundsRef.current.equals(next)) {
      boundsRef.current = next
      map.fitBounds(next, { padding: [48, 60], maxZoom: 15, animate: false })
    }
    return () => { layers.remove() }
  }, [visits, result, offline, fitTrack, track])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !track?.length) return
    const lines = track.map(part => part.map(p => L.latLng(p.latitude, p.longitude)))
    const trace = L.polyline(lines, { color: '#c05f29', weight: 5, opacity: .95, interactive: false }).addTo(map)
    return () => { trace.remove() }
  }, [track, offline])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !current) return
    const here = L.latLng(current.latitude,current.longitude)
    const marker = L.circleMarker(here, { radius: 9, color: '#fff', weight: 3, pane: 'tooltipPane',
      fillColor: '#1765d7', fillOpacity: 1 }).bindTooltip('Вы здесь').addTo(map)
    if (follow) map.setView(here, Math.max(14, map.getZoom()), { animate: false })
    return () => { marker.remove() }
  }, [current, follow, result, offline])

  return <div ref={container} className="trip-map" role="application" aria-label="Маршрут на карте" />
}
