import * as L from 'leaflet'

export const BASHKORTOSTAN_BOUNDS = L.latLngBounds([51.5, 53], [56.6, 60.01])
export const PLACE_ZOOM = 14
export const OSM_CREDIT = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'

// Only the background changes. All overlays stay in the same Leaflet EPSG:3857 view.
export function addOsmBasemap(map: L.Map, recenter: () => void, centerTitle = 'Вернуть карту к исходной точке') {
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: OSM_CREDIT,
    maxZoom: 19,
    updateWhenIdle: true,
    referrerPolicy: 'strict-origin-when-cross-origin',
  })
  const controls = L.DomUtil.create('div', 'osm-controls')
  L.DomEvent.disableClickPropagation(controls)
  L.DomEvent.disableScrollPropagation(controls)
  const label = L.DomUtil.create('label', 'osm-toggle', controls)
  const checkbox = L.DomUtil.create('input', '', label)
  checkbox.type = 'checkbox'
  checkbox.checked = true
  label.append('OpenStreetMap')
  const center = L.DomUtil.create('button', 'osm-center', controls)
  center.type = 'button'
  center.title = centerTitle
  center.setAttribute('aria-label', center.title)
  center.onclick = recenter
  const notice = L.DomUtil.create('div', 'osm-notice', controls)
  notice.setAttribute('role', 'status')
  notice.hidden = true
  notice.append('Не удалось загрузить карту. ')
  const retry = L.DomUtil.create('button', '', notice)
  retry.type = 'button'
  retry.textContent = 'Повторить'
  retry.onclick = () => {
    notice.hidden = true
    tiles.redraw()
  }
  const control = new L.Control({ position: 'topleft' })
  control.onAdd = () => controls
  control.addTo(map)
  map.attributionControl.setPrefix(false)
  const container = map.getContainer()
  const toggle = () => {
    notice.hidden = true
    container.classList.toggle('osm-visible', checkbox.checked)
    if (checkbox.checked) tiles.addTo(map)
    else tiles.remove()
  }
  checkbox.onchange = toggle
  tiles.on('loading', () => { notice.hidden = true })
  tiles.on('tileerror', () => { if (map.hasLayer(tiles)) notice.hidden = false })
  toggle()
  return () => {
    tiles.remove()
    control.remove()
    container.classList.remove('osm-visible')
  }
}
