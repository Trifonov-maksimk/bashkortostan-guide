import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, MapPin } from 'lucide-react'

export type RegionMapRegion = {
  id: number
  name: string
  region_type?: string
  parent_id?: number | null
  map_key?: string | null
  description?: string | null
}

export type RegionMapAttraction = {
  slug: string
  id: number
  name: string
  region_id?: number
  region?: { id?: number; name: string } | string
  short_description?: string | null
  description?: string | null
}

type MapFeature = {
  key: string
  name: string
  type: 'район' | 'город'
}

const cityIds = new Set([
  'Агидель',
  'Кумертау',
  'Межгорье',
  'Нефтекамск',
  'Октябрьский',
  'Салават',
  'Сибай',
  'Стерлитамак',
  'Уфа',
])

const decorativeIds = new Set(['polyline2801', 'polyline2994', 'path13', 'path8483'])

function getFeatureName(feature: MapFeature) {
  return feature.type === 'город' ? `г. ${feature.name}` : `${feature.name} район`
}

function cleanSvg(markup: string) {
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const root = document.documentElement
  if (root.localName !== 'svg' || document.querySelector('parsererror')) {
    throw new Error('Некорректная SVG-карта')
  }

  root.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((node) => node.remove())
  // The source SVG contains an opaque page-sized background rectangle.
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

  const features: MapFeature[] = []
  root.querySelectorAll('path[id]').forEach((path) => {
    const key = path.id
    if (decorativeIds.has(key)) return
    const feature: MapFeature = {
      key,
      name: key,
      type: cityIds.has(key) ? 'город' : 'район',
    }
    features.push(feature)
    path.setAttribute('data-region-key', key)
    path.setAttribute('data-region-type', feature.type)
    path.setAttribute('role', 'button')
    path.setAttribute('tabindex', '0')
    path.setAttribute('focusable', 'true')
    path.setAttribute('aria-label', `${getFeatureName(feature)} — выбрать`)
  })

  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', 'Интерактивная карта районов и городов Башкортостана')
  root.removeAttribute('width')
  root.removeAttribute('height')
  return { markup: new XMLSerializer().serializeToString(root), features }
}

export function RegionMap({ regions, attractions, selectedKey, onSelectFeature }: {
  regions: RegionMapRegion[]
  attractions: RegionMapAttraction[]
  selectedKey: string
  onSelectFeature: (key: string) => void
}) {
  const mapRef = useRef<HTMLDivElement>(null)
  const [mapMarkup, setMapMarkup] = useState('')
  const [features, setFeatures] = useState<MapFeature[]>([])
  const [mapError, setMapError] = useState(false)
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/bashkortostan-regions.svg')
      .then((response) => {
        if (!response.ok) throw new Error('Карта недоступна')
        return response.text()
      })
      .then((markup) => {
        const parsed = cleanSvg(markup)
        if (cancelled) return
        setFeatures(parsed.features)
        setMapMarkup(parsed.markup)
      })
      .catch(() => {
        if (!cancelled) setMapError(true)
      })

    return () => { cancelled = true }
  }, [])

  const selectedFeature = useMemo(
    () => features.find((feature) => feature.key === selectedKey) ?? null,
    [features, selectedKey],
  )
  const hoveredFeature = useMemo(
    () => features.find((feature) => feature.key === hoveredKey) ?? null,
    [features, hoveredKey],
  )
  const backendRegion = regions.find(region => region.map_key === selectedKey || region.name === selectedKey)
  const related = regions.filter(region => region.parent_id === backendRegion?.id && region.parent_id != null)
  const selectedName = backendRegion?.name ?? (selectedFeature ? getFeatureName(selectedFeature) : '')
  const regionAttractions = backendRegion
    ? attractions.filter((attraction) => {
        const regionId = attraction.region_id ??
          (typeof attraction.region === 'object' ? attraction.region.id : undefined)
        return regionId === backendRegion.id || related.some(city => city.id === regionId)
      })
    : []

  useEffect(() => {
    const svg = mapRef.current?.querySelector('svg')
    if (!svg) return

    svg.querySelectorAll('[data-region-key]').forEach((path) => {
      path.setAttribute("aria-pressed", String(path.getAttribute("data-region-key") === selectedKey))
      path.classList.toggle('is-selected', path.getAttribute('data-region-key') === selectedKey)
      path.classList.toggle('is-hovered', path.getAttribute('data-region-key') === hoveredKey)
    })
  }, [mapMarkup, selectedKey, hoveredKey])

  useEffect(() => {
    const svg = mapRef.current?.querySelector('svg')
    if (!svg) return

    const findRegionPath = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<SVGPathElement>('[data-region-key]') : null
    const handlePointerOver = (event: Event) => {
      const key = findRegionPath(event.target)?.getAttribute('data-region-key')
      if (key) setHoveredKey(key)
    }
    const handlePointerOut = (event: Event) => {
      const current = findRegionPath(event.target)
      const next = findRegionPath((event as PointerEvent).relatedTarget)
      if (current && current !== next) setHoveredKey(null)
    }
    const handleFocusIn = (event: Event) => {
      const key = findRegionPath(event.target)?.getAttribute('data-region-key')
      if (key) setHoveredKey(key)
    }
    const handleFocusOut = () => setHoveredKey(null)
    const handleClick = (event: Event) => {
      const key = findRegionPath(event.target)?.getAttribute('data-region-key')
      if (key) onSelectFeature(key)
    }
    const handleKeyDown = (event: Event) => {
      const keyboardEvent = event as KeyboardEvent
      const key = findRegionPath(event.target)?.getAttribute('data-region-key')
      if (key && (keyboardEvent.key === 'Enter' || keyboardEvent.key === ' ')) {
        keyboardEvent.preventDefault()
        onSelectFeature(key)
      }
    }

    svg.addEventListener('pointerover', handlePointerOver)
    svg.addEventListener('pointerout', handlePointerOut)
    svg.addEventListener('focusin', handleFocusIn)
    svg.addEventListener('focusout', handleFocusOut)
    svg.addEventListener('click', handleClick)
    svg.addEventListener('keydown', handleKeyDown)
    return () => {
      svg.removeEventListener('pointerover', handlePointerOver)
      svg.removeEventListener('pointerout', handlePointerOut)
      svg.removeEventListener('focusin', handleFocusIn)
      svg.removeEventListener('focusout', handleFocusOut)
      svg.removeEventListener('click', handleClick)
      svg.removeEventListener('keydown', handleKeyDown)
    }
  }, [mapMarkup, onSelectFeature])

  return (
    <section className="region-map-section section" id="territories">
      <div className="section-label">02 — ИССЛЕДУЙ РЕГИОН</div>
      <div className="section-heading region-map-heading">
        <div>
          <h2>Башкортостан <em>на карте</em></h2>
          <p>Выберите район или город — посмотрим, что интересного рядом.</p>
        </div>
        <label className="territory-picker">Районы и города
          <select value={backendRegion?.id ?? ''} onChange={e => {
            const region = regions.find(r => r.id === Number(e.target.value))
            onSelectFeature(region?.map_key ?? region?.name ?? '')
          }}>
            <option value="">Выберите территорию</option>
            {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
      </div>

      <div className="region-map-layout">
        <div className="region-map-canvas">
          <div className="region-map-hint" aria-live="polite">
            {hoveredFeature ? getFeatureName(hoveredFeature) : 'Наведите на территорию или выберите её'}
          </div>
          {mapMarkup ? (
            <div
              ref={mapRef}
              className="region-map-svg"
              dangerouslySetInnerHTML={{ __html: mapMarkup }}
            />
          ) : (
            <div className="region-map-loading" role={mapError ? 'alert' : 'status'}>
              {mapError ? 'Не удалось загрузить карту. Обновите страницу.' : 'Загружаем карту…'}
            </div>
          )}
          <div className="region-map-legend">
            <span><i className="legend-district" /> Районы</span>
            <span><i className="legend-city" /> Города</span>
          </div>
        </div>

        <aside className="region-map-details" aria-live="polite">
          {selectedName ? (
            <>
              <div className="region-map-detail-kicker">
                <MapPin size={15} />
                {selectedKey === 'Уфа'
                  ? 'СТОЛИЦА БАШКОРТОСТАНА'
                  : (backendRegion?.region_type ?? selectedFeature?.type) === 'город' ? 'ГОРОД' : 'ТЕРРИТОРИЯ БАШКОРТОСТАНА'}
              </div>
              <h3>{selectedName}</h3>
              <p className="region-map-description">
                {backendRegion?.parent_id
                  ? regions.find(r => r.id === backendRegion.parent_id)?.name
                  : related.length ? related.map(r => r.name).join(', ') : backendRegion?.description}
              </p>

              <div className="region-map-attractions">
                <div className="region-map-attractions-heading">
                  <strong>Что посмотреть</strong>
                  <span>{regionAttractions.length.toString().padStart(2, '0')}</span>
                </div>
                {regionAttractions.length > 0 ? (
                  regionAttractions.slice(0, 3).map((attraction) => (
                    <a className="region-map-attraction" href={`/places/${encodeURIComponent(attraction.slug)}`} key={attraction.id}>
                      <span>{attraction.name}</span>
                      <ArrowUpRight size={16} />
                    </a>
                  ))
                ) : (
                  <p className="region-map-empty">
                    Каталог мест для этой территории будет пополняться.
                  </p>
                )}
              </div>
              {backendRegion && <a className="region-map-link" href={`/regions/${backendRegion.id}`}>
                Открыть территорию <ArrowUpRight size={16} />
              </a>}
            </>
          ) : (
            <p>Выберите район на карте, чтобы открыть его описание и достопримечательности.</p>
          )}
        </aside>
      </div>
    </section>
  )
}
