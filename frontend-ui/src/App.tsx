import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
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
import { RegionMap, type RegionMapAttraction, type RegionMapRegion } from './RegionMap'
import { AttractionPage } from './AttractionPage'
import { AdminPage } from './AdminPage'
import { SuggestPlacePage } from './SuggestPlacePage'
import { AuthPage } from './AuthPage'
import { AccountPage } from './AccountPage'
import {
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
} from './tourismApi'
import './App.css'

const TourismMap = lazy(() => import('./TourismMap').then((module) => ({ default: module.TourismMap })))

type AuthUser = {
  id: number
  username: string
  email: string | null
  display_name?: string | null
  is_admin?: boolean
}

function App() {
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
  return <HomePage />
}

const CATALOG_PAGE_SIZE = 12

function mapRegionKey(name: string) {
  return name.trim().replace(/^г\.\s*/iu, '').replace(/\s+район$/iu, '').trim()
}

function normalizeMapRegionName(name: string) {
  return mapRegionKey(name).toLocaleLowerCase('ru-RU')
}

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

function routeMetricLabel(count: number) {
  const noun = routeNoun(count)
  if (noun === 'маршрут') return 'уникальный маршрут'
  return noun === 'маршрута' ? 'уникальных маршрута' : 'уникальных маршрутов'
}

function HomePage() {
  const [attractions, setAttractions] = useState<Attraction[]>([])
  const [mapAttractions, setMapAttractions] = useState<Attraction[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [regions, setRegions] = useState<RegionMapRegion[]>([])
  const [routes, setRoutes] = useState<TouristRoute[]>([])
  const [routesLoading, setRoutesLoading] = useState(true)
  const [routesError, setRoutesError] = useState(false)
  const [routesRetry, setRoutesRetry] = useState(0)
  const [expandedRouteId, setExpandedRouteId] = useState<number | null>(null)
  const [selectedRegionId, setSelectedRegionId] = useState('all')
  const [selectedRegionKey, setSelectedRegionKey] = useState('Ишимбайский')
  const [search, setSearch] = useState('')
  const [activeCategoryId, setActiveCategoryId] = useState<number | null>(null)
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false)
  const [catalogError, setCatalogError] = useState(false)
  const [hasMoreAttractions, setHasMoreAttractions] = useState(false)
  const [catalogRetry, setCatalogRetry] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const catalogQueryRef = useRef('')
  const [authNotice, setAuthNotice] = useState(() => {
    const authResult = new URLSearchParams(window.location.search).get('auth')
    if (authResult === 'success') return 'Вход через VK ID выполнен.'
    if (authResult === 'error') return 'Не удалось войти через VK ID. Попробуйте ещё раз.'
    if (authResult === 'unconfigured') return 'Вход через VK ID пока не настроен.'
    return ''
  })

  useEffect(() => {
    fetch(`${USER_API}/users/me`, { credentials: 'include' })
      .then((response) => (response.ok ? response.json() as Promise<AuthUser> : null))
      .then((user) => setCurrentUser(user))
      .catch(() => setCurrentUser(null))

    const url = new URL(window.location.href)
    if (url.searchParams.has('auth')) {
      url.searchParams.delete('auth')
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }, [])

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

  const initialRegion = regions.find((region) =>
    normalizeMapRegionName(region.name) === normalizeMapRegionName(selectedRegionKey),
  )
  const activeMapRegionId = selectedRegionId === 'all' && selectedRegionKey === 'Ишимбайский'
    ? String(initialRegion?.id ?? 'all')
    : selectedRegionId

  const handleRegionFeatureSelect = (key: string) => {
    setSelectedRegionKey(key)
    const matchingRegion = regions.find((region) =>
      normalizeMapRegionName(region.name) === normalizeMapRegionName(key),
    )
    setSelectedRegionId(matchingRegion ? String(matchingRegion.id) : 'all')
  }

  const handleMapRegionChange = (regionId: string) => {
    setSelectedRegionId(regionId || 'all')
    const matchingRegion = regions.find((region) => String(region.id) === regionId)
    setSelectedRegionKey(matchingRegion ? mapRegionKey(matchingRegion.name) : '')
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchAttractions({ limit: 100, signal: controller.signal })
      .then(setMapAttractions)
      .catch(() => setMapAttractions([]))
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
    const queryKey = (activeCategoryId ?? 'all') + '|' + search.trim()
    catalogQueryRef.current = queryKey
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setCatalogLoading(true)
      setCatalogError(false)
      fetchAttractions({
        query: search,
        categoryId: activeCategoryId,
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
  }, [search, activeCategoryId, catalogRetry])

  const loadMoreAttractions = async () => {
    const queryKey = (activeCategoryId ?? 'all') + '|' + search.trim()
    setCatalogLoadingMore(true)
    try {
      const nextPage = await fetchAttractions({
        query: search,
        categoryId: activeCategoryId,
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
        <a href="#" className="logo">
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
          <a href="#district-map" onClick={() => setMenuOpen(false)}>Районы</a>
          <a href="#tourism-map" onClick={() => setMenuOpen(false)}>Места на карте</a>
          <a href="#routes" onClick={() => setMenuOpen(false)}>Маршруты</a>
          <a href="#about" onClick={() => setMenuOpen(false)}>О регионе</a>
        </nav>

        <div className="header-account">
          {currentUser ? (
            <>
              <span className="header-user-name">
                {currentUser.display_name || currentUser.username}
              </span>
              <a className="header-auth header-account-link" href="/account"><LogIn size={16} /><span>Личный кабинет</span></a>
              {currentUser.is_admin && <a className="admin-header-link" href="/admin">Админ-панель</a>}
              <button className="header-auth header-auth-secondary" onClick={logout}>
                <LogOut size={16} />
                <span>Выйти</span>
              </button>
            </>
          ) : (
            <a className="header-auth" href="/login">
              <LogIn size={16} />
              <span>Личный кабинет</span>
            </a>
          )}
        </div>

        <button className="header-ai" onClick={() => setAiOpen(true)}>
          <Sparkles size={16} />
          ИИ-помощник
        </button>

        <button
          className="mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Открыть меню"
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

      <section className="hero">
        <div className="hero-background" aria-hidden="true">
          <span className="hero-sun" />
          <span className="hero-hill hero-hill-back" />
          <span className="hero-hill hero-hill-front" />
        </div>
        <img
          className="hero-toratau"
          src="/toratau-hero.png"
          alt="Гора Торатау на фоне южноуральского пейзажа"
          fetchPriority="high"
        />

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
              <strong>54</strong>
              <span>туристических места</span>
            </div>
            <div>
              <strong>{routesLoading ? '—' : routes.length}</strong>
              <span>{routesLoading ? 'маршрутов' : routeMetricLabel(routes.length)}</span>
            </div>
            <div>
              <strong>7</strong>
              <span>природных территорий</span>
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

      <RegionMap
        regions={regions}
        attractions={mapAttractions as RegionMapAttraction[]}
        selectedKey={selectedRegionKey}
        onSelectFeature={handleRegionFeatureSelect}
      />

      <Suspense fallback={<section className="tourism-map-section tourism-map-loading" id="tourism-map">Загружаем интерактивную карту…</section>}>
        <TourismMap
          attractions={mapAttractions}
          categories={categories}
          regions={regions}
          regionId={activeMapRegionId}
          onRegionChange={handleMapRegionChange}
        />
      </Suspense>

      <section className="places section" id="places">
        <div className="section-label">03 — ВЫБЕРИ СВОЁ НАПРАВЛЕНИЕ</div>

        <div className="section-heading">
          <div>
            <h2>Места, которые <em>впечатляют</em></h2>
            <p>Самые интересные уголки Башкортостана — в одном месте.</p>
            <a className="suggest-place-link" href="/suggest-place"><MapPin size={15} /> Предложить место</a>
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
            placeholder="Найти место, район или достопримечательность..."
          />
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
            <article className="place-card" key={place.id}>
              <div className="place-image">
                <a className="place-image-link" href={placeUrl} aria-label={place.name}>
                  {image
                    ? <img src={image} alt={place.name} loading="lazy" />
                    : <span className="place-image-placeholder"><Mountain size={34} /></span>}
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
              </div>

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
            <button className="button-primary" onClick={loadMoreAttractions} disabled={catalogLoadingMore}>
              {catalogLoadingMore ? 'Загружаем…' : 'Показать ещё места'}
              {!catalogLoadingMore && <ArrowDown size={17} />}
            </button>
          </div>
        )}
      </section>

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
              <p>План поездки с остановками, временем в пути и заметками о местах.</p>
            </div>
            {!routesLoading && !routesError && <span className="places-count">{routes.length} {routeNoun(routes.length)}</span>}
          </div>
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
              {routes.map((route) => {
                const expanded = expandedRouteId === route.id
                const image = route.stops.length ? getAttractionImage(route.stops[0].attraction) : null
                return (
                  <article className={expanded ? 'route-card is-expanded' : 'route-card'} key={route.id}>
                    {image
                      ? <img className="route-card-image" src={image} alt="" loading="lazy" />
                      : <div className="route-card-image route-card-image-placeholder"><Mountain size={30} /></div>}
                    <div className="route-card-content">
                      <div className="route-card-meta">
                        <span><Footprints size={14} /> {route.difficulty}</span>
                        {route.duration_hours != null && <span><Clock3 size={14} /> {route.duration_hours} ч</span>}
                        <span><MapPin size={14} /> {route.stops.length} {stopNoun(route.stops.length)}</span>
                      </div>
                      <h3>{route.name}</h3>
                      <p>{route.description}</p>
                      {(route.start_point || route.end_point) && <small className="route-card-endpoints">{route.start_point || 'Башкортостан'} → {route.end_point || 'Башкортостан'}</small>}
                      {expanded && (
                        <ol className="route-stops" id={`route-stops-${route.id}`}>
                          {route.stops.map((stop) => (
                            <li key={stop.id}>
                              <a href={`/places/${encodeURIComponent(stop.attraction.slug)}`}>{stop.attraction.name}</a>
                              {stop.notes && <p>{stop.notes}</p>}
                              {stop.travel_minutes_from_previous != null && <small>В пути: {stop.travel_minutes_from_previous} мин.</small>}
                            </li>
                          ))}
                        </ol>
                      )}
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
        </div>
      </section>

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
              Умный помощник подберёт интересные места и поможет
              составить маршрут с учётом ваших предпочтений.
            </p>
          </div>
          <button className="button-primary" onClick={() => setAiOpen(true)}>
            Спросить ИИ <ArrowUpRight size={18} />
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
        <span>Путешествуй. Исследуй. Вдохновляйся.</span>
        <span>© 2026 Башкортостан</span>
      </footer>

      {aiOpen && (
        <div className="modal-backdrop" onClick={() => setAiOpen(false)}>
          <div className="ai-modal" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setAiOpen(false)}>
              <X />
            </button>
            <div className="assistant-icon"><Sparkles size={25} /></div>
            <span className="section-label">ИНТЕЛЛЕКТУАЛЬНЫЙ ПОМОЩНИК</span>
            <h2>Привет! Я БашГид.</h2>
            <p>
              Скоро здесь можно будет рассказать о своих предпочтениях,
              а я помогу подобрать путешествие по Башкортостану.
            </p>
            <div className="ai-suggestions">
              <button onClick={() => setSearch('горы')}>Хочу в горы</button>
              <button onClick={() => setSearch('озеро')}>Люблю озёра</button>
              <button onClick={() => setSearch('пещера')}>Интересна история</button>
            </div>
            <button className="button-primary" onClick={() => {
              setAiOpen(false)
              document.getElementById('places')?.scrollIntoView({ behavior: 'smooth' })
            }}>
              Подобрать места <ArrowRight size={17} />
            </button>
          </div>
        </div>
      )}
    </main>
  )
}

export default App
