import { useEffect, useMemo, useRef, useState } from 'react'
import type { Region } from './tourismApi'

type Feature = { key: string; type: 'район' | 'город' }

const cities = new Set([
  'Агидель', 'Кумертау', 'Межгорье', 'Нефтекамск', 'Октябрьский',
  'Салават', 'Сибай', 'Стерлитамак', 'Уфа',
])
const decorativeIds = new Set(['polyline2801', 'polyline2994', 'path13', 'path8483'])

function normalizeName(value: string) {
  return value.trim().toLocaleLowerCase('ru-RU')
    .replace(/^г\.\s*/u, '')
    .replace(/\s+район$/u, '')
}

function sanitizeSvg(source: string) {
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = parsed.documentElement
  if (root.localName !== 'svg' || parsed.querySelector('parsererror')) throw new Error('Некорректная SVG-карта')
  root.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((node) => node.remove())
  root.querySelector('#rect7168')?.remove()
  ;[root, ...root.querySelectorAll('*')].forEach((node) => {
    for (const attribute of [...node.attributes]) {
      if (
        /^on/i.test(attribute.name) ||
        /javascript:/i.test(attribute.value) ||
        (/^(?:xlink:)?href$/i.test(attribute.name) && !attribute.value.trim().startsWith('#'))
      ) node.removeAttribute(attribute.name)
    }
  })
  const features: Feature[] = []
  root.querySelectorAll('path[id]').forEach((path) => {
    const key = path.id
    if (decorativeIds.has(key)) return
    const type = cities.has(key) ? 'город' : 'район'
    features.push({ key, type })
    path.setAttribute('data-filter-region', key)
    path.setAttribute('data-region-type', type)
    path.setAttribute('role', 'button')
    path.setAttribute('tabindex', '0')
    path.setAttribute('focusable', 'true')
    path.setAttribute('aria-label', `${type === 'город' ? `г. ${key}` : `${key} район`} — выбрать`)
  })
  root.removeAttribute('width')
  root.removeAttribute('height')
  return { markup: new XMLSerializer().serializeToString(root), features }
}

function RegionSvgFilter({ regions, selectedRegionId, onSelect }: {
  regions: Pick<Region, 'id' | 'name'>[]
  selectedRegionId: string
  onSelect: (regionId: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [markup, setMarkup] = useState('')
  const [features, setFeatures] = useState<Feature[]>([])
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let active = true
    fetch('/bashkortostan-regions.svg')
      .then((response) => {
        if (!response.ok) throw new Error('Map unavailable')
        return response.text()
      })
      .then((source) => {
        const result = sanitizeSvg(source)
        if (!active) return
        setFeatures(result.features)
        setMarkup(result.markup)
      })
      .catch(() => { if (active) setLoadFailed(true) })
    return () => { active = false }
  }, [])

  const selectedKey = useMemo(() => {
    const selected = regions.find((region) => String(region.id) === selectedRegionId)
    return selected ? features.find((feature) => normalizeName(feature.key) === normalizeName(selected.name))?.key ?? '' : ''
  }, [features, regions, selectedRegionId])

  useEffect(() => {
    const root = rootRef.current?.querySelector('svg')
    if (!root) return
    root.querySelectorAll<SVGPathElement>('[data-filter-region]').forEach((path) => {
      path.classList.toggle('is-filter-selected', path.dataset.filterRegion === selectedKey)
    })
  }, [markup, selectedKey])

  useEffect(() => {
    const root = rootRef.current?.querySelector('svg')
    if (!root) return
    const selectPath = (target: EventTarget | null) => {
      const path = target instanceof Element ? target.closest<SVGPathElement>('[data-filter-region]') : null
      const key = path?.dataset.filterRegion
      if (!key) return
      const region = regions.find((item) => normalizeName(item.name) === normalizeName(key))
      if (region) onSelect(String(region.id))
    }
    const click = (event: Event) => selectPath(event.target)
    const keydown = (event: Event) => {
      const keyboard = event as KeyboardEvent
      if (keyboard.key === 'Enter' || keyboard.key === ' ') {
        keyboard.preventDefault()
        selectPath(event.target)
      }
    }
    root.addEventListener('click', click)
    root.addEventListener('keydown', keydown)
    return () => {
      root.removeEventListener('click', click)
      root.removeEventListener('keydown', keydown)
    }
  }, [markup, onSelect, regions])

  return (
    <div className="region-svg-filter">
      <div className="region-svg-filter-heading"><strong>Выберите район или город</strong><button type="button" onClick={() => onSelect('')}>Сбросить</button></div>
      {markup ? <div className="region-svg-filter-map" ref={rootRef} dangerouslySetInnerHTML={{ __html: markup }} /> : <p className="region-svg-filter-message">{loadFailed ? 'SVG-карта не загрузилась.' : 'Загружаем карту территорий…'}</p>}
      <div className="region-svg-filter-legend"><span><i className="legend-district" /> Районы</span><span><i className="legend-city" /> Города</span><span>{features.length} территорий</span></div>
    </div>
  )
}

export { RegionSvgFilter }
