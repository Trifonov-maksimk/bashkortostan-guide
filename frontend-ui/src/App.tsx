import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Car,
  Mountain,
  Search,
  Sparkles,
  MapPin,
  Clock3,
  ChevronDown,
  Footprints,
  LogIn,
  LogOut,
  Menu,
  X,
} from 'lucide-react'
import { AttractionPage } from './AttractionPage'
import { AdminPage } from './AdminPage'
import { SuggestPlacePage } from './SuggestPlacePage'
import { AuthPage } from './AuthPage'
import { AccountPage } from './AccountPage'
import { Favorite } from './TravelActions'
import {
  fetchAllPlaces,
  fetchAttractions,
  fetchCategories,
  fetchRegions,
  fetchRoutes,
  getAttractionImage,
  getName,
  USER_API,
  type Attraction,
  type Category,
  type TouristRoute,
  type Region,
} from './tourismApi'
import { RegionMap } from './RegionMap'
import './App.css'
import { Lightning, WeatherBadge, WeatherLayer } from './WeatherScene'
import { useWeather } from './weather'
import { useIntro } from './useIntro'
import './explore.css'
import { ThemeToggle } from './ThemeToggle'
import { AssistantChat } from './AssistantChat'
import { EventPreview } from './EventFeed'
import { VideoLibrary } from './VideoLibrary'
import { NoticeBell } from './FeedbackButton'

const TourismMap = lazy(() => import('./TourismMap').then((module) => ({ default: module.TourismMap })))
const TripPage = lazy(() => import('./TripPage'))
const DiscoverPage = lazy(() => import('./DiscoverPage'))
const EventPage = lazy(() => import('./EventPage'))
const JourneyPage = lazy(() => import('./JourneyPage'))
const CommunityPage = lazy(() => import('./CommunityPage'))
const JoinPage = lazy(() => import('./Companions').then(m => ({ default: m.Join })))
const FacilityExplorer = lazy(() => import('./FacilityExplorer'))
const FacilityAdmin = lazy(() => import('./FacilityAdmin'))
const VideoAdmin = lazy(() => import('./VideoAdmin'))
const NotificationsPage = lazy(() => import('./NotificationsPage'))

// Cursor repulsion: adjust these distances (in CSS pixels) to tune the effect.
const FIREFLY_ESCAPE_RADIUS = 250
const FIREFLY_ESCAPE_DISTANCE = 130

type AuthUser = {
  id: number
  username: string
  email: string | null
  display_name?: string | null
  is_admin?: boolean
}

function HeroButterfly({ className, wingTone }: { className: string; wingTone: string }) {
  return (
    <span className={`hero-butterfly ${className}`} style={{ '--wing-tone': wingTone } as CSSProperties}>
      <svg viewBox="0 0 64 56" aria-hidden="true">
        <g className="hero-butterfly-wing hero-butterfly-wing-left">
          <path d="M31 27C24 16 16 4 8 8 0 12 7 26 27 32 16 27 7 28 6 36c-1 9 11 12 25 0Z" />
          <path className="hero-butterfly-wing-detail" d="M27 29 10 11m16 20L8 35m17-3L14 43" />
        </g>
        <g className="hero-butterfly-wing hero-butterfly-wing-right">
          <path d="M33 27C40 16 48 4 56 8c8 4 1 18-19 24 11-5 20-4 21 4 1 9-11 12-25 0Z" />
          <path className="hero-butterfly-wing-detail" d="m37 29 17-18m-16 20 18 4m-17-3 11 11" />
        </g>
        <path className="hero-butterfly-body" d="M31.2 23c.1-4 1-6 1.5-6s1.4 2 1.5 6l1.1 16c.1 2-1.1 4-2.6 4s-2.7-2-2.6-4Z" />
        <path className="hero-butterfly-antenna" d="M32 19c-1-4-3-6-6-7m6 7c1-4 3-6 6-7" />
      </svg>
    </span>
  )
}

function HeroAtmosphere() {
  const sceneRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const frameRef = useRef<number | null>(null)
  const [sunActivated, setSunActivated] = useState(false)
  const [nightMode, setNightMode] = useState(() => document.documentElement.dataset.time === 'night')

  useEffect(() => {
    const themeObserver = new MutationObserver(() => {
      setNightMode(document.documentElement.dataset.time === 'night')
    })
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] })
    const scene = sceneRef.current
    const hero = scene?.closest<HTMLElement>('.hero')
    if (!scene || !hero || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => themeObserver.disconnect()

    const resetPointerEffects = () => {
      pointerRef.current = null
      if (frameRef.current != null) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      hero.style.setProperty('--sun-proximity', '0')
      scene.style.setProperty('--sun-proximity', '0')
      scene.querySelectorAll<HTMLElement>('.hero-firefly').forEach((firefly) => {
        firefly.style.setProperty('--escape-x', '0px')
        firefly.style.setProperty('--escape-y', '0px')
        firefly.classList.remove('is-escaping')
      })
    }

    const updatePointerEffects = (clientX: number, clientY: number) => {
      const heroBounds = hero.getBoundingClientRect()
      if (
        clientX < heroBounds.left || clientX > heroBounds.right
        || clientY < heroBounds.top || clientY > heroBounds.bottom
      ) {
        resetPointerEffects()
        setSunActivated(false)
        return
      }
      pointerRef.current = { x: clientX, y: clientY }
      if (frameRef.current != null) return
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null
        const pointer = pointerRef.current
        const sun = hero.querySelector('.hero-sun')
        if (!pointer || !sun) return
        const sunBounds = sun.getBoundingClientRect()
        const centerX = sunBounds.left + sunBounds.width / 2
        const centerY = sunBounds.top + sunBounds.height / 2
        const distance = Math.hypot(pointer.x - centerX, pointer.y - centerY)
        const proximity = Math.pow(Math.max(0, 1 - distance / 360), 1.65)
        scene.style.setProperty('--sun-proximity', proximity.toFixed(3))
        hero.style.setProperty('--sun-proximity', proximity.toFixed(3))
        const sceneBounds = scene.getBoundingClientRect()
        scene.querySelectorAll<HTMLElement>('.hero-firefly').forEach((firefly) => {
          // offsetLeft/Top are the firefly's orbit origin and ignore its CSS flight animation.
          const originX = sceneBounds.left + firefly.offsetLeft + firefly.offsetWidth / 2
          const originY = sceneBounds.top + firefly.offsetTop + firefly.offsetHeight / 2
          const deltaX = originX - pointer.x
          const deltaY = originY - pointer.y
          const fireflyDistance = Math.hypot(deltaX, deltaY)
          const strength = Math.max(0, 1 - fireflyDistance / FIREFLY_ESCAPE_RADIUS)
          const escapeDistance = Math.pow(strength, 0.55) * FIREFLY_ESCAPE_DISTANCE
          const directionX = fireflyDistance ? deltaX / fireflyDistance : 0
          const directionY = fireflyDistance ? deltaY / fireflyDistance : -1
          firefly.style.setProperty('--escape-x', `${(directionX * escapeDistance).toFixed(1)}px`)
          firefly.style.setProperty('--escape-y', `${(directionY * escapeDistance).toFixed(1)}px`)
          firefly.classList.toggle('is-escaping', strength > 0.025)
        })
      })
    }

    const handlePointerMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== 'touch') updatePointerEffects(event.clientX, event.clientY)
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('blur', resetPointerEffects)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('blur', resetPointerEffects)
      if (frameRef.current != null) window.cancelAnimationFrame(frameRef.current)
      themeObserver.disconnect()
    }
  }, [])

  return (
    <>
      <div ref={sceneRef} className="hero-background" data-sun-activated={sunActivated || undefined}>
      <span className="hero-atmosphere-glow" />
      <span aria-hidden="true" className="hero-mist" /><span aria-hidden="true" className="hero-flare" />
      <span className="hero-stars" aria-hidden="true" />
      <span className="hero-cloud hero-cloud-one" />
      <span className="hero-cloud hero-cloud-two" />
      <span className="hero-cloud hero-cloud-three" />
      <span className="hero-cloud hero-cloud-four" />
      <span className="hero-hill hero-hill-back" />
      <span className="hero-hill hero-hill-front" />
      <span className="hero-particle hero-particle-one" />
      <span className="hero-particle hero-particle-two" />
      <span className="hero-particle hero-particle-three" />
      <HeroButterfly className="hero-butterfly-one" wingTone="#8b614b" />
      <HeroButterfly className="hero-butterfly-two" wingTone="#9a7956" />
      <HeroButterfly className="hero-butterfly-three" wingTone="#786b51" />
      <span className="hero-firefly hero-firefly-one" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-two" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-three" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-four" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-five" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-six" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-seven" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-eight" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-nine" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-ten" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-eleven" aria-hidden="true" />
      <span className="hero-firefly hero-firefly-twelve" aria-hidden="true" />
      </div>
      <button
        className="hero-sun"
        type="button"
        aria-label={nightMode ? 'Оживить лунную сцену' : 'Оживить солнечную сцену'}
        aria-pressed={sunActivated}
        onClick={() => setSunActivated(active => !active)}
      >
        <span className="hero-sun-pulse" />
        <span className="hero-sun-rays" />
        <span className="hero-moon" aria-hidden="true" />
      </button>
    </>
  )
}

function App() {
  if (/^\/notifications\/?$/.test(location.pathname)) return <Suspense fallback={<main className="section">Открываем уведомления…</main>}>
    <NotificationsPage />
  </Suspense>
  if (window.location.pathname === '/admin' || window.location.pathname === '/admin/') {
    return <AdminPage />
  }
  if (window.location.pathname === '/suggest-place' || window.location.pathname === '/suggest-place/') {
    return <SuggestPlacePage />
  }
  if (window.location.pathname === '/login' || window.location.pathname === '/login/') {
    return <AuthPage mode="login" />
  }
  if (window.location.pathname === '/register' || window.location.pathname === '/register/') {
    return <AuthPage mode="register" />
  }
  if (window.location.pathname === '/setup-admin' || window.location.pathname === '/setup-admin/') {
    return <AuthPage mode="bootstrap" />
  }
  if (window.location.pathname === '/verify-email') {
    return <AuthPage mode="verify" />
  }
  if (window.location.pathname === '/forgot-password' || window.location.pathname === '/forgot-password/') {
    return <AuthPage mode="forgot" />
  }
  if (window.location.pathname === '/reset-password' || window.location.pathname === '/reset-password/') {
    return <AuthPage mode="reset" />
  }
  if (window.location.pathname === '/account' || window.location.pathname === '/account/') {
    return <AccountPage />
  }
  const placeMatch = window.location.pathname.match(/^\/places\/([^/]+)\/?$/)
  if (placeMatch) {
    let slug = placeMatch[1]
    try {
      slug = decodeURIComponent(slug)
    } catch {
      // Keep the raw path segment so the page displays a normal not-found state.
    }
    return <AttractionPage slug={slug} />
  }
  if (window.location.pathname === '/credits') return <CreditsPage />
  if (/^\/videos\/admin\/?$/.test(location.pathname)) return <Suspense fallback={<main className="section">Открываем видеотеку…</main>}>
    <VideoAdmin />
  </Suspense>
  if (/^\/facilities\/admin\/?$/.test(location.pathname)) return <Suspense fallback={<main className="section">Открываем редактор…</main>}>
    <FacilityAdmin />
  </Suspense>
  const community = location.pathname.match(/^\/community(?:\/([a-f0-9]{32}))?\/?$/)
  if (community || location.pathname === '/join') return <Suspense fallback={<main className="section">Открываем БашГид…</main>}>
    {community ? <CommunityPage slug={community[1]} /> : <JoinPage />}
  </Suspense>
  const journey = window.location.pathname.match(/^\/journeys(?:\/(new|\d+))?\/?$/)
  if (journey) return <Suspense fallback={<main className="section">Открываем путешествия…</main>}>
    <JourneyPage page={journey[1]} />
  </Suspense>
  const events = window.location.pathname.match(/^\/events(?:\/(admin|\d+))?\/?$/)
  if (events) return <Suspense fallback={<main className="section">Открываем афишу…</main>}>
    <EventPage page={events[1]} />
  </Suspense>
  if (/^\/discover\/?$/.test(window.location.pathname)) {
    return <Suspense fallback={<main className="section">Открываем подбор…</main>}><DiscoverPage /></Suspense>
  }
  if (window.location.pathname.startsWith('/routes/')) {
    return <Suspense fallback={<main className="section">Открываем маршруты…</main>}><TripPage /></Suspense>
  }
  const regionMatch = window.location.pathname.match(/^\/regions\/(\d+)\/?$/)
  if (regionMatch) return <RegionPage id={Number(regionMatch[1])} />
  if (window.location.pathname !== '/') return <main className="section"><h1>Страница не найдена</h1><a href="/">На главную</a></main>
  return <HomePage />
}

const CATALOG_PAGE_SIZE = 12
const ROUTE_PAGE_SIZE = 9

function routeNoun(count: number) {
  const lastTwo = count % 100
  const last = count % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'маршрутов'
  if (last === 1) return 'маршрут'
  if (last >= 2 && last <= 4) return 'маршрута'
  return 'маршрутов'
}

function stopNoun(count: number) {
  const lastTwo = count % 100
  const last = count % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'остановок'
  if (last === 1) return 'остановка'
  if (last >= 2 && last <= 4) return 'остановки'
  return 'остановок'
}

function CreditsPage() {
  const [items, setItems] = useState<Attraction[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetchAllPlaces(controller.signal)
      .then(setItems)
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])
  return <main className="section region-page">
    <a className="inline-link" href="/#places">← К каталогу</a>
    <h1>Фотографии каталога</h1>
    <p>Авторы и лицензии снимков с Wikimedia Commons. Ссылки ведут на страницы оригиналов. В карточках использованы уменьшенные копии.</p>
    {failed ? <p role="alert">Не удалось загрузить список.</p> : !items ? <p>Загружаем список…</p>
      : items.flatMap(({ id, name, photo_credit, gallery_credits }) =>
        [photo_credit, ...(gallery_credits ?? [])].map(credit => credit && <article key={id + credit.url} className="credit-row">
        <img loading="lazy" src={credit.url} alt="" width={90} height={64} />
        <div><a href={credit.source} target="_blank" rel="noreferrer">{name} ↗</a>
          {credit.caption && <small className="source-line">{credit.caption}</small>}
          <small className="source-line">{credit.author} · <a href={credit.license_url} target="_blank" rel="noreferrer">{credit.license}</a></small>
        </div>
      </article>))}
  </main>
}

function RegionPage({ id }: { id: number }) {
  const [region, setRegion] = useState<Region | null>()
  const [related, setRelated] = useState<Region[]>([])
  const [places, setPlaces] = useState<Attraction[]>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchRegions(controller.signal), fetchAllPlaces(controller.signal)])
      .then(([regions, items]) => {
        const current = regions.find(item => item.id === id)
        setRegion(current ?? null)
        setRelated(regions.filter(r => r.parent_id === id || r.id === current?.parent_id))
        setPlaces(items.filter(item => item.region_id === id || item.region.parent_id === id))
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [id])
  return <main className="section region-page">
    <a className="inline-link" href="/?map=regions#district-map">← К карте районов</a>
    {failed ? <p role="alert">Не удалось загрузить территорию.</p> : region ? <>
      <h1>{region.name}</h1><p>{region.description}</p>
      <p><a className="inline-link" href={'/events?region_id=' + id}>Афиша событий ↗</a></p>
      {related.map(r => <p key={r.id}><a className="inline-link" href={`/regions/${r.id}`}>{r.name} ↗</a></p>)}
      {places.length > 0 ? <a className="inline-link" href={`/?region=${id}#places`}>Фильтровать каталог</a>
        : <p>Здесь пока нет опубликованных мест. <a className="inline-link" href={`/suggest-place?region=${id}`}>Предложить место ↗</a></p>}
      {places.map(place => <a key={place.id} className="region-map-attraction" href={`/places/${encodeURIComponent(place.slug)}`}>{place.name}<ArrowUpRight size={18} /></a>)}
    </> : <p>{region === null ? 'Территория не найдена' : 'Загружаем территорию…'}</p>}
  </main>
}

function HomePage() {
  const [mapMode, setMapMode] = useState(() => new URLSearchParams(location.search).get('map') || 'places')
  const [feature, setFeature] = useState('')
  const [mapStatus, setMapStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [season, setSeason] = useState('')
  const [sort, setSort] = useState('photos')
  const [district, setDistrict] = useState(() => new URLSearchParams(location.search).get('region') ?? '')
  const [attractions, setAttractions] = useState<Attraction[]>([])
  const [mapAttractions, setMapAttractions] = useState<Attraction[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [routes, setRoutes] = useState<TouristRoute[]>([])
  const [routesLoading, setRoutesLoading] = useState(true)
  const [routesError, setRoutesError] = useState(false)
  const [routesRetry, setRoutesRetry] = useState(0)
  const [routeRegion, setRouteRegion] = useState('')
  const [visibleRoutes, setVisibleRoutes] = useState(ROUTE_PAGE_SIZE)
  const routeRegions = regions.filter(r => routes.some(route => route.stops.some(({ attraction: a }) =>
    r.id === a.region_id || r.id === a.region.parent_id)))
  const filteredRoutes = routes.filter(route => !routeRegion || route.stops.some(({ attraction: a }) =>
    Number(routeRegion) === a.region_id || Number(routeRegion) === a.region.parent_id))
  const [expandedRouteId, setExpandedRouteId] = useState<number | null>(null)
  const [selectedRegionId, setSelectedRegionId] = useState('all')
  const [search, setSearch] = useState('')
  const [activeCategoryId, setActiveCategoryId] = useState<number | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false)
  const [catalogError, setCatalogError] = useState(false)
  const [hasMoreAttractions, setHasMoreAttractions] = useState(false)
  const [catalogRetry, setCatalogRetry] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>()
  const weather = useWeather(currentUser?.is_admin ? currentUser.id : undefined)
  const sceneReady = currentUser !== undefined && weather.ready
  useIntro(sceneReady, weather.season, weather.mode)
  const catalogQueryRef = useRef('')
  const [authNotice, setAuthNotice] = useState(() => {
    const authResult = new URLSearchParams(window.location.search).get('auth')
    if (authResult === 'success') return 'Вход через VK ID выполнен.'
    if (authResult === 'error') return 'Не удалось войти через VK ID. Попробуйте ещё раз.'
    if (authResult === 'unconfigured') return 'Вход через VK ID пока не настроен.'
    return ''
  })

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${USER_API}/users/me`, { credentials: 'include', signal: controller.signal })
      .then((response) => (response.ok ? response.json() as Promise<AuthUser> : null))
      .then((user) => { if (!controller.signal.aborted) setCurrentUser(user) })
      .catch(() => { if (!controller.signal.aborted) setCurrentUser(null) })

    const url = new URL(window.location.href)
    if (url.searchParams.has('auth')) {
      url.searchParams.delete('auth')
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!aiOpen) return
    const previous = document.activeElement
    const modal = document.querySelector<HTMLElement>('.ai-modal')
    modal?.querySelector('input')?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && modal) {
        const targets = modal.querySelectorAll<HTMLElement>('button:enabled, input, summary, details[open] a, .assistant-catalog-link, .smart-place a')
        const first = targets[0]
        const last = targets[targets.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
      if (event.key === 'Escape') setAiOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [aiOpen])

  const logout = async () => {
    try {
      const response = await fetch(`${USER_API}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })
      if (!response.ok) throw new Error('Logout request failed')
      setCurrentUser(null)
      setAuthNotice('Вы вышли из аккаунта.')
    } catch {
      setAuthNotice('Не удалось завершить выход. Попробуйте ещё раз.')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchCategories(controller.signal)
      .then(setCategories)
      .catch(() => setCategories([]))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchRegions(controller.signal)
      .then(setRegions)
      .catch(() => setRegions([]))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchAllPlaces(controller.signal)
      .then(items => { setMapAttractions(items); setMapStatus('ready') })
      .catch(() => { if (!controller.signal.aborted) setMapStatus('error') })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchRoutes(controller.signal)
      .then(setRoutes)
      .catch(() => {
        if (!controller.signal.aborted) setRoutesError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setRoutesLoading(false)
      })
    return () => controller.abort()
  }, [routesRetry])

  useEffect(() => {
    const queryKey = JSON.stringify([activeCategoryId, search.trim(), season, sort, district])
    catalogQueryRef.current = queryKey
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setCatalogLoading(true)
      setCatalogError(false)
      fetchAttractions({
        query: search,
        categoryId: activeCategoryId,
        regionId: district ? Number(district) : null, season, sort,
        limit: CATALOG_PAGE_SIZE,
        offset: 0,
        signal: controller.signal,
      })
        .then((items) => {
          setAttractions(items)
          setHasMoreAttractions(items.length === CATALOG_PAGE_SIZE)
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setAttractions([])
            setHasMoreAttractions(false)
            setCatalogError(true)
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setCatalogLoading(false)
        })
    }, search.trim() ? 250 : 0)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [search, activeCategoryId, catalogRetry, district, season, sort])

  const loadMoreAttractions = async () => {
    const queryKey = JSON.stringify([activeCategoryId, search.trim(), season, sort, district])
    setCatalogLoadingMore(true)
    try {
      const nextPage = await fetchAttractions({
        query: search,
        categoryId: activeCategoryId,
        regionId: district ? Number(district) : null, season, sort,
        limit: CATALOG_PAGE_SIZE,
        offset: attractions.length,
      })
      if (catalogQueryRef.current !== queryKey) return
      setAttractions((current) => [...current, ...nextPage])
      setHasMoreAttractions(nextPage.length === CATALOG_PAGE_SIZE)
    } catch {
      if (catalogQueryRef.current === queryKey) setCatalogError(true)
    } finally {
      setCatalogLoadingMore(false)
    }
  }

  return (
    <main>
      <header className="header">
        <a href="#" className="logo" aria-label="Башкортостан — на главную">
          <span className="logo-icon">
            <Mountain size={25} />
          </span>
          <span>
            <strong>БАШКОРТОСТАН</strong>
            <small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small>
          </span>
        </a>

        <nav className={menuOpen ? 'nav nav-open' : 'nav'}>
          <a href="#places" onClick={() => setMenuOpen(false)}>Места</a>
          <a href="#district-map" onClick={() => setMenuOpen(false)}>Интерактивная карта</a>
          <a href="#routes" onClick={() => setMenuOpen(false)}>Маршруты</a>
          <a href="/events">Афиша</a>
          <a href="#about" onClick={() => setMenuOpen(false)}>О регионе</a>
        </nav>

        <div className="header-account">
          <ThemeToggle />
          {currentUser ? (
            <>
              <NoticeBell />
              <span className="header-user-name">
                {currentUser.display_name || currentUser.username}
              </span>
              <a aria-label="Личный кабинет" className="header-auth header-account-link" href="/account"><LogIn size={16} /><span>Личный кабинет</span></a>
              {currentUser.is_admin && <a className="admin-header-link" href="/admin">Админ-панель</a>}
              <button aria-label="Выйти" className="header-auth header-auth-secondary" onClick={logout}>
                <LogOut size={16} />
                <span>Выйти</span>
              </button>
            </>
          ) : (
            <a aria-label="Войти" className="header-auth" href="/login">
              <LogIn size={16} />
              <span>Личный кабинет</span>
            </a>
          )}
        </div>

        <button aria-label="Подбор мест" className="header-ai" onClick={() => setAiOpen(true)}>
          <Sparkles size={16} />
            Подбор мест
        </button>

        <button
          className="mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-expanded={menuOpen} aria-label={menuOpen ? "Закрыть меню" : "Открыть меню"}
        >
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>

      {authNotice && (
        <div className="auth-notice" role="status" onClick={() => setAuthNotice('')}>
          {authNotice}
          <button aria-label="Закрыть уведомление" onClick={() => setAuthNotice('')}>
            <X size={15} />
          </button>
        </div>
      )}

      <section className="hero" data-weather={weather.mode} data-season={weather.season}>
        <HeroAtmosphere />
        {weather.mode === 'storm' && <Lightning />}
        <img
          className="hero-toratau"
          src="/toratau-hero.png"
          alt="Гора Торатау на фоне южноуральского пейзажа"
          fetchPriority="high"
        />

        <img className="hero-spruces" alt="" aria-hidden="true"
          src={weather.season === 'winter' ? '/hero-spruces-winter.webp' : '/hero-spruces.webp'} />
        <WeatherLayer mode={weather.mode} season={weather.season} />
        <WeatherBadge {...weather} />
        <div className="hero-content">
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ОТКРОЙ СЕРДЦЕ ЮЖНОГО УРАЛА
          </div>

          <h1>
            Место, где
            <br />
            начинается
            <br />
            <em>открытие.</em>
          </h1>

          <p className="hero-description">
            Горы, которым миллионы лет. Реки, помнящие легенды.
            И места, в которые хочется возвращаться.
          </p>

          <div className="hero-actions">
            <a href="#places" className="button-primary">
              Исследовать Башкортостан
              <ArrowUpRight size={18} />
            </a>
            <a href="#about" className="button-text">
              Узнать больше <ArrowDown size={16} />
            </a>
          </div>

          <div className="hero-stats">
            <div>
              <strong>{mapStatus === 'ready' ? mapAttractions.length : '—'}</strong>
              <span>мест в каталоге</span>
            </div>
            <div>
              <strong>{routesLoading ? '—' : routes.length}</strong>
              <span>{routesLoading ? 'маршрутов' : routeNoun(routes.length)}</span>
            </div>
            <div>
              <strong>{regions.length || '—'}</strong>
              <span>районов и городов</span>
            </div>
          </div>
        </div>

        <div className="hero-caption">
          <MapPin size={15} />
          <span>Южный Урал · Республика Башкортостан</span>
        </div>

        <div className="hero-index">01 / 04</div>
      </section>

      <section className="intro section" id="about">
        <div className="section-label">01 — НАЧНИ ПУТЕШЕСТВИЕ</div>

        <div className="intro-grid">
          <h2>
            Не просто
            <br />
            точка на карте.
            <br />
            <em>Целый мир.</em>
          </h2>

          <div className="intro-text">
            <p>
              Башкортостан — это удивительное сочетание дикой природы,
              древней истории и культуры. Здесь каждый поворот дороги
              открывает новую историю.
            </p>
            <a href="#district-map" className="inline-link">
              Открыть карту районов <ArrowRight size={17} />
            </a>
          </div>
        </div>
      </section>

      <div id="district-map" className="map-modes" role="group" aria-label="Отображение карты">
        <button aria-pressed={mapMode === 'places'} onClick={() => setMapMode('places')}>Места с координатами</button>
        <button aria-pressed={mapMode === 'regions'} onClick={() => setMapMode('regions')}>Районы и города</button>
        <button aria-pressed={mapMode === 'facilities'} onClick={() => setMapMode('facilities')}>Инфраструктура</button>
      </div>
      {mapStatus === 'error' && <p className="section" role="alert">Не удалось загрузить места на карте. <a href="/">Обновить страницу</a></p>}
      {mapMode === 'facilities' ? <section className="facility-section">
        <span className="section-label">В ДОРОГЕ</span><h2>Инфраструктура</h2>
        <Suspense fallback={<p>Открываем карту…</p>}><FacilityExplorer /></Suspense>
      </section> : mapMode === 'regions' ? <RegionMap regions={regions} attractions={mapAttractions} selectedKey={feature} onSelectFeature={setFeature} /> :
      <Suspense fallback={<section className="tourism-map-section tourism-map-loading">Загружаем интерактивную карту…</section>}>
        <TourismMap
          attractions={mapAttractions}
          categories={categories}
          regions={regions}
          regionId={selectedRegionId}
          onRegionChange={setSelectedRegionId}
        />
      </Suspense>}

      <section className="places section" id="places">
        <div className="section-label">03 — ВЫБЕРИ СВОЁ НАПРАВЛЕНИЕ</div>

        <div className="section-heading">
          <div>
            <h2>Места, которые <em>впечатляют</em></h2>
            <p>Самые интересные уголки Башкортостана — в одном месте.</p>
            <div className="route-entry">
              <a className="inline-link" href="/discover#nearby"><MapPin size={15} /> Рядом со мной</a>
              <a className="inline-link" href="/suggest-place">Предложить место</a>
            </div>
          </div>
          <span className="places-count">
            {catalogLoading && attractions.length === 0
              ? 'ЗАГРУЗКА'
              : attractions.length.toString().padStart(2, '0') + ' ПОКАЗАНО'}
          </span>
        </div>

        <div className="search-bar">
          <Search size={20} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Поиск в каталоге" maxLength={200} placeholder="Найти место, район или достопримечательность..."
          />
        </div>

        <div className="catalog-options">
          <label>Территория<select value={district} onChange={e => setDistrict(e.target.value)}>
            <option value="">Вся республика</option>{regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
          <label>Лучшее время<select value={season} onChange={e => setSeason(e.target.value)}>
            <option value="">Все сезоны</option>{[...new Set(mapAttractions.map(a => a.best_season).filter(Boolean))].map(s => <option key={s}>{s}</option>)}
          </select></label>
          <label>Порядок<select value={sort} onChange={e => setSort(e.target.value)}>
            <option value="photos">Сначала с фото</option><option value="name">По алфавиту</option><option value="newest">Сначала новые</option><option value="duration">Сначала короткие визиты</option>
          </select></label>
        </div>
        <div className="category-list">
          <button
            className={activeCategoryId === null ? 'category active' : 'category'}
            onClick={() => setActiveCategoryId(null)}
          >
            Все места
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              className={activeCategoryId === category.id ? 'category active' : 'category'}
              onClick={() => setActiveCategoryId(category.id)}
            >
              {category.name}
            </button>
          ))}
        </div>

        <div className="places-grid">
          {attractions.map((place, index) => {
            const image = getAttractionImage(place)
            const placeUrl = '/places/' + encodeURIComponent(place.slug)
            return (
            <article className={image ? 'place-card' : 'place-card text-place'} key={place.id}>
              <Favorite compact kind="places" id={place.id} name={place.name} />
              {image ? <div className="place-image">
                <a className="place-image-link" href={placeUrl} aria-label={place.name}>
                  <img src={image} alt={place.name} loading="lazy" referrerPolicy="no-referrer" />
                </a>
                <span className="place-number">
                  {(index + 1).toString().padStart(2, '0')}
                </span>
                <a
                  className="place-arrow"
                  href={placeUrl}
                  aria-label={'Подробнее: ' + place.name}
                >
                  <ArrowUpRight size={21} />
                </a>
              </div> : <div className="place-kicker">
                <span>{String(index + 1).padStart(2, '0')} / {place.category.name}</span><ArrowUpRight size={22} />
              </div>}

              <div className="place-info">
                <span className="place-region">
                  <MapPin size={13} />
                  {getName(place.region) || 'Башкортостан'}
                </span>
                <h3><a href={placeUrl}>{place.name}</a></h3>
                <p>{place.short_description}</p>
              </div>
            </article>
            )
          })}
        </div>

        {catalogLoading && attractions.length === 0 && (
          <div className="empty-state" role="status">Загружаем туристические места…</div>
        )}

        {catalogError && (
          <div className="catalog-error" role="alert">
            <p>Не удалось загрузить каталог. Проверьте подключение и попробуйте ещё раз.</p>
            <button className="category" onClick={() => setCatalogRetry((value) => value + 1)}>
              Повторить
            </button>
          </div>
        )}

        {!catalogLoading && !catalogError && attractions.length === 0 && (
          <div className="empty-state">
            Ничего не найдено. Попробуйте изменить поисковый запрос или категорию.
          </div>
        )}

        {hasMoreAttractions && !catalogError && (
          <div className="catalog-more">
            <button className="button-primary" onClick={loadMoreAttractions} disabled={catalogLoadingMore || catalogLoading}>
              {catalogLoadingMore ? 'Загружаем…' : 'Показать ещё места'}
              {!catalogLoadingMore && <ArrowDown size={17} />}
            </button>
          </div>
        )}
      </section>

      <VideoLibrary mode="home" />
      <section className="routes-section" id="routes">
        <div className="quote-section">
          <div className="quote-background" />
          <div className="quote-content">
            <span>03 — В ПУТЬ</span>
            <h2>
              Лучшие истории
              <br />
              случаются <em>в дороге.</em>
            </h2>
            <p>
              Готовые маршруты помогут увидеть больше,
              не тратя время на планирование.
            </p>
            <a className="button-light" href="#route-list">
              Смотреть маршруты <ArrowRight size={18} />
            </a>
          </div>
        </div>
        <div className="route-list-section section" id="route-list">
          <div className="section-heading">
            <div>
              <span className="section-label">ПОДБОРКИ ДЛЯ ПУТЕШЕСТВИЯ</span>
              <h2>Маршруты <em>по Башкортостану</em></h2>
              <p>Откройте маршрут, чтобы увидеть путь по дорогам, расстояние и время в пути. Или соберите свою поездку.</p>
              <div className="route-entry">
                <a className="button-primary" href="/routes/new">Создать маршрут <ArrowRight size={17} /></a>
                <a className="inline-link" href="/discover"><Sparkles size={16} />Подобрать путешествие</a>
                <a className="inline-link" href="/discover#nearby">Рядом со мной</a>
                <a className="inline-link" href="/routes/mine">Мои маршруты</a>
                <a className="inline-link" href="/journeys">Мои путешествия ↗</a>
                <a className="inline-link" href="/community">Рассказы путешественников ↗</a>
                <a className="inline-link" href="/pocket.html">Загрузки ↗</a>
              </div>
            </div>
            {!routesLoading && !routesError && <span className="places-count">{filteredRoutes.length} {routeNoun(filteredRoutes.length)}</span>}
          </div>
          {routeRegions.length > 0 && <label className="territory-picker route-picker">Где побывать
            <select value={routeRegion} onChange={e => {
              setRouteRegion(e.target.value)
              setVisibleRoutes(ROUTE_PAGE_SIZE)
              setExpandedRouteId(null)
            }}>
              <option value="">Вся республика</option>
              {routeRegions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>}
          {routesLoading ? (
            <div className="routes-state" role="status">Загружаем маршруты…</div>
          ) : routesError ? (
            <div className="routes-state" role="alert">
              Не удалось загрузить маршруты.
              <button className="category" onClick={() => {
                setRoutesLoading(true)
                setRoutesError(false)
                setRoutesRetry((value) => value + 1)
              }}>Повторить</button>
            </div>
          ) : routes.length === 0 ? (
            <div className="routes-state">Маршруты скоро появятся. Пока можно выбрать места в каталоге.</div>
          ) : (
            <div className="route-cards">
              {filteredRoutes.slice(0, visibleRoutes).map((route) => {
                const expanded = expandedRouteId === route.id
                const image = route.stops.map(stop => getAttractionImage(stop.attraction)).find(Boolean)
                return (
                  <article className={expanded ? 'route-card is-expanded' : 'route-card'} key={route.id}>
                    <Favorite compact kind="routes" id={route.id} name={route.name} />
                    {image
                      ? <img className="route-card-image" src={image} alt="" loading="lazy" />
                      : <div className="route-card-image route-card-image-placeholder"><Mountain size={30} /></div>}
                    <div className="route-card-content">
                      <div className="route-card-meta">
                        <span>{route.travel_mode === 'pedestrian' ? <><Footprints size={14} /> Пешком</> : <><Car size={14} /> На машине</>} · {route.difficulty}</span>
                        {route.duration_hours != null && <span><Clock3 size={14} /> ≈ {route.duration_hours.toLocaleString('ru-RU')} ч</span>}
                        <span><MapPin size={14} /> {route.stops.length} {stopNoun(route.stops.length)}</span>
                      </div>
                      <h3><a href={`/routes/${route.id}`}>{route.name}</a></h3>
                      <p>{route.description}</p>
                      {(route.start_point || route.end_point) && <small className="route-card-endpoints">{route.start_point || 'Башкортостан'} → {route.end_point || 'Башкортостан'}</small>}
                      {expanded && (
                        <ol className="route-stops" id={`route-stops-${route.id}`}>
                          {route.stops.map((stop) => (
                            <li key={stop.id}>
                              <a href={`/places/${encodeURIComponent(stop.attraction.slug)}`}>{stop.attraction.name}</a>
                              {stop.attraction.latitude != null && stop.attraction.longitude != null && (
                                <a className="stop-map-link" href={`/?lat=${stop.attraction.latitude}&lon=${stop.attraction.longitude}#district-map`} aria-label={`На карте · ${stop.attraction.name}`}><MapPin size={14} /> На карте</a>
                              )}
                              {stop.notes && <p>{stop.notes}</p>}
                              {stop.travel_minutes_from_previous != null && <small>В пути: {stop.travel_minutes_from_previous} мин.</small>}
                            </li>
                          ))}
                        </ol>
                      )}
                      <a className="route-card-toggle route-map-link" href={`/routes/${route.id}`}><MapPin size={14} /> Открыть маршрут</a>
                      <button
                        className="route-card-toggle"
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={expanded ? `route-stops-${route.id}` : undefined}
                        disabled={route.stops.length === 0}
                        onClick={() => setExpandedRouteId(expanded ? null : route.id)}
                      >
                        {route.stops.length === 0 ? 'Точки маршрута скоро появятся' : expanded ? 'Свернуть остановки' : 'Посмотреть остановки'} <ChevronDown size={16} />
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
          {!routesLoading && !routesError && visibleRoutes < filteredRoutes.length && (
            <div className="catalog-more">
              <button className="button-primary" type="button"
                onClick={() => setVisibleRoutes(count => count + ROUTE_PAGE_SIZE)}>
                Показать ещё маршруты <ArrowDown size={17} />
              </button>
            </div>
          )}
        </div>
      </section>

      <EventPreview />
      <section className="assistant-section section">
        <div className="assistant-card">
          <div className="assistant-icon">
            <Sparkles size={27} />
          </div>
          <div>
            <span className="section-label">ВАШ ЛИЧНЫЙ ГИД</span>
            <h2>
              Не знаете, куда отправиться?
              <br />
              <em>Спросите у БашГида.</em>
            </h2>
            <p>
              Подберите места по интересам или узнайте, что есть рядом. Если локальная модель отключена, работает поиск по каталогу.
            </p>
          </div>
          <button className="button-primary" onClick={() => setAiOpen(true)}>
            Спросить БашГида <ArrowUpRight size={18} />
          </button>
        </div>
      </section>

      <footer className="footer">
        <a href="#" className="logo footer-logo">
          <span className="logo-icon"><Mountain size={23} /></span>
          <span>
            <strong>БАШКОРТОСТАН</strong>
            <small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small>
          </span>
        </a>
        <div className="footer-services">
          <a className="inline-link" href="/pocket.html#install">Установить БашГид ↗</a>
          <a className="inline-link" href="/community">Сообщество ↗</a>
          <a className="inline-link" href="/community?tab=videos">Видеопутеводитель ↗</a>
          <a className="inline-link" href="/credits">Фотографии и лицензии ↗</a>
        </div>
        <span>© 2026 Башкортостан</span>
      </footer>

      {aiOpen && (
        <div className="modal-backdrop" onClick={() => setAiOpen(false)}>
          <div className="ai-modal" role="dialog" aria-modal="true" aria-labelledby="assistant-title" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" type="button" aria-label="Закрыть подбор мест" onClick={() => setAiOpen(false)}>
              <X />
            </button>
            <div className="assistant-icon"><Sparkles size={25} /></div>
            <h2 id="assistant-title">Привет! Я БашГид.</h2>
            <p>
              Расскажите, что вам интересно, и я найду подходящие места в каталоге Башкортостана.
            </p>
            <AssistantChat />
            <a className="assistant-catalog-link" href="#places" onClick={() => setAiOpen(false)}>Перейти к каталогу</a>
          </div>
        </div>
      )}
    </main>
  )
}

export default App
