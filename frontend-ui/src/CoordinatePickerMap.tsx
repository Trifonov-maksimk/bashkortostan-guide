import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addOsmBasemap, BASHKORTOSTAN_BOUNDS, PLACE_ZOOM } from './osmBasemap'

export type MapCoordinates = { latitude: number | null; longitude: number | null }

const MAP_CENTER: L.LatLngExpression = [54.735, 56.0]

function CoordinatePickerMap({ value, onChange, center }: {
  value: MapCoordinates
  center?: { latitude: number; longitude: number }
  onChange?: (coordinates: { latitude: number; longitude: number }) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange)
  const initialValue = useRef(value.latitude != null && value.longitude != null ? value : center ?? value)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) return

    const { latitude, longitude } = initialValue.current
    const point = latitude != null && longitude != null ? L.latLng(latitude, longitude) : null
    const map = L.map(container, {
      center: point ?? MAP_CENTER,
      zoom: point ? PLACE_ZOOM : 6,
      minZoom: 5,
      maxZoom: 18,
      scrollWheelZoom: false,
      zoomControl: false,
      maxBounds: BASHKORTOSTAN_BOUNDS.pad(0.25),
      maxBoundsViscosity: 0.82,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    const removeBasemap = addOsmBasemap(map, () => {
      const marker = markerRef.current
      if (marker && map.hasLayer(marker)) map.setView(marker.getLatLng(), PLACE_ZOOM)
      else if (point) map.setView(point, PLACE_ZOOM)
      else map.fitBounds(BASHKORTOSTAN_BOUNDS)
    })

    const markerIcon = L.divIcon({
      className: 'coordinate-picker-marker',
      html: '<span></span>',
      iconSize: L.point(30, 38),
      iconAnchor: L.point(15, 27),
    })
    if (onChangeRef.current) map.on('click', (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng
      onChangeRef.current?.({ latitude: lat, longitude: lng })
    })
    mapRef.current = map
    markerRef.current = L.marker(point ?? MAP_CENTER, { icon: markerIcon, draggable: Boolean(onChangeRef.current) })
    markerRef.current.on('dragend', () => {
      const point = markerRef.current?.getLatLng()
      if (point) onChangeRef.current?.({ latitude: point.lat, longitude: point.lng })
    })
    const resizeObserver = new ResizeObserver(() => map.invalidateSize())
    resizeObserver.observe(container)
    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize())

    return () => {
      window.cancelAnimationFrame(resizeFrame)
      resizeObserver.disconnect()
      removeBasemap()
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const marker = markerRef.current
    if (!map || !marker) return
    if (value.latitude == null || value.longitude == null) {
      marker.remove()
      return
    }
    marker.setLatLng([value.latitude, value.longitude]).addTo(map)
    map.panTo([value.latitude, value.longitude], { animate: false })
  }, [value.latitude, value.longitude])

  return <div className="coordinate-picker-map" ref={containerRef} role="application" aria-label={onChange ? "Выбор координат места на карте" : "Расположение места на карте"} />
}

export { CoordinatePickerMap }
