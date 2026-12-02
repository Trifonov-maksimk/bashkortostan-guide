import * as L from 'leaflet'

export const BASHKORTOSTAN_BOUNDS = L.latLngBounds([51.5, 53], [56.6, 59.8])

const waterCourses: L.LatLngExpression[][] = [
  [[56.45, 55.55], [56.1, 55.62], [55.85, 55.75], [55.55, 55.58], [55.28, 55.68], [55.02, 55.88], [54.74, 55.97], [54.42, 55.96], [54.05, 55.88], [53.62, 55.95], [53.3, 55.72], [52.96, 55.48], [52.56, 55.3], [52.15, 55.21], [51.72, 55.18]],
  [[56.45, 58.65], [56.08, 58.35], [55.78, 58.12], [55.5, 57.8], [55.22, 57.48], [54.96, 57.02], [54.82, 56.55], [54.72, 56.12]],
  [[55.1, 54.9], [54.88, 55.12], [54.68, 55.35], [54.5, 55.62], [54.34, 55.9]],
]

const highways: L.LatLngExpression[][] = [
  [[54.735, 55.972], [54.98, 55.91], [55.28, 55.7], [55.48, 55.53], [55.78, 55.1], [56.09, 54.26]],
  [[54.735, 55.972], [54.42, 55.99], [54.08, 55.98], [53.82, 55.96], [53.625, 55.95], [53.36, 55.925], [53.02, 55.86], [52.77, 55.79]],
  [[54.735, 55.972], [54.53, 56.34], [54.32, 56.78], [54.13, 57.23], [53.97, 58.4], [53.38, 58.5], [52.72, 58.66]],
  [[54.735, 55.972], [54.73, 55.48], [54.61, 54.98], [54.5, 54.42], [54.48, 53.47]],
]

const localRoads: L.LatLngExpression[][] = [
  [[54.82, 55.87], [54.77, 55.95], [54.73, 56.03], [54.68, 56.09]],
  [[54.79, 56.07], [54.72, 55.93], [54.67, 55.88], [54.62, 55.96]],
  [[54.77, 55.92], [54.7, 55.85], [54.64, 55.82]],
]

const cityLabels = [
  { name: 'Уфа', position: [54.7388, 55.9721] as L.LatLngExpression, capital: true },
  { name: 'Нефтекамск', position: [56.088, 54.263] as L.LatLngExpression },
  { name: 'Октябрьский', position: [54.48, 53.47] as L.LatLngExpression },
  { name: 'Стерлитамак', position: [53.625, 55.95] as L.LatLngExpression },
  { name: 'Салават', position: [53.36, 55.925] as L.LatLngExpression },
  { name: 'Кумертау', position: [52.77, 55.79] as L.LatLngExpression },
  { name: 'Сибай', position: [52.72, 58.66] as L.LatLngExpression },
  { name: 'Межгорье', position: [54.23, 57.96] as L.LatLngExpression },
  { name: 'Агидель', position: [55.91, 53.93] as L.LatLngExpression },
]

function addDoubleStroke(group: L.LayerGroup, points: L.LatLngExpression[], color: string, width: number, pane: string, dashArray?: string) {
  L.polyline(points, {
    pane,
    interactive: false,
    color: '#fffdf5',
    opacity: 0.9,
    weight: width + 2.6,
    lineCap: 'round',
    lineJoin: 'round',
    ...(dashArray ? { dashArray: `${width + 4},${width + 5}` } : {}),
  }).addTo(group)
  L.polyline(points, {
    pane,
    interactive: false,
    color,
    opacity: 0.92,
    weight: width,
    lineCap: 'round',
    lineJoin: 'round',
    ...(dashArray ? { dashArray } : {}),
  }).addTo(group)
}

export function addStylizedBasemap(map: L.Map) {
  const paneName = 'bashkortostan-base-details'
  if (!map.getPane(paneName)) {
    const pane = map.createPane(paneName)
    pane.style.zIndex = '350'
    pane.style.pointerEvents = 'none'
  }

  const details = L.layerGroup().addTo(map)
  highways.forEach((road) => addDoubleStroke(details, road, '#d19a64', 2.8, paneName))
  localRoads.forEach((road) => addDoubleStroke(details, road, '#d7b98c', 1.4, paneName, '5 7'))

  waterCourses.forEach((course, index) => {
    L.polyline(course, {
      pane: paneName,
      interactive: false,
      color: '#fffdf8',
      opacity: 0.88,
      weight: index === 0 ? 7 : 5,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(details)
    L.polyline(course, {
      pane: paneName,
      interactive: false,
      color: '#79b7bc',
      opacity: 0.95,
      weight: index === 0 ? 3.6 : 2.5,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(details)
  })

  const labels = cityLabels.map((city) => L.marker(city.position, {
    pane: 'markerPane',
    interactive: false,
    keyboard: false,
    icon: L.divIcon({
      className: `atlas-city-label${city.capital ? ' atlas-city-capital' : ''}`,
      html: `<span class="atlas-city-dot"></span><span class="atlas-city-name">${city.name}</span>`,
      iconSize: L.point(city.capital ? 82 : 96, 22),
      iconAnchor: L.point(city.capital ? 41 : 48, 11),
    }),
  }).addTo(map))

  const updateLabels = () => {
    const zoom = map.getZoom()
    labels.forEach((label, index) => {
      const visible = zoom >= 7 || index === 0 || (zoom >= 6.5 && [1, 3].includes(index))
      label.setOpacity(visible ? 1 : 0)
    })
  }
  updateLabels()
  map.on('zoomend', updateLabels)

  return () => {
    map.off('zoomend', updateLabels)
    details.remove()
    labels.forEach((label) => label.remove())
  }
}
