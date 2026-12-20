import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addStylizedBasemap, BASHKORTOSTAN_BOUNDS } from './styledBasemap'

export type MapCoordinates = { latitude: number | null; longitude: number | null }

const MAP_CENTER: L.LatLngExpression = [54.735, 56.0]

function CoordinatePickerMap({ value, onChange }: {
  value: MapCoordinates
  onChange?: (coordinates: { latitude: number; longitude: number }) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const container = containerRef.current
    if (!container || mapRef.current) return

    const map = L.map(container, {
      center: MAP_CENTER,
      zoom: 6,
      minZoom: 5,
      maxZoom: 18,
      scrollWheelZoom: false,
      zoomControl: false,
      maxBounds: BASHKORTOSTAN_BOUNDS.pad(0.25),
      maxBoundsViscosity: 0.82,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(map)
    map.attributionControl?.addAttribution('Авторская схема Башкортостана')
    const removeBasemap = addStylizedBasemap(map)

    const markerIcon = L.divIcon({
      className: 'coordinate-picker-marker',
      html: '<span></span>',
      iconSize: L.point(30, 38),
      iconAnchor: L.point(15, 36),
    })
    if (onChangeRef.current) map.on('click', (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng
      onChangeRef.current?.({ latitude: lat, longitude: lng })
    })
    mapRef.current = map
    markerRef.current = L.marker(MAP_CENTER, { icon: markerIcon, draggable: Boolean(onChangeRef.current) }).addTo(map)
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
      marker.setOpacity(0)
      return
    }
    marker.setOpacity(1)
    marker.setLatLng([value.latitude, value.longitude])
    map.panTo([value.latitude, value.longitude], { animate: false })
  }, [value.latitude, value.longitude])

  return <div className="coordinate-picker-map" ref={containerRef} role="application" aria-label={onChange ? "Выбор координат места на карте" : "Расположение места на схеме"} />
}

export { CoordinatePickerMap }
