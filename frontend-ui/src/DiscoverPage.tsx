import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Car, Compass, Footprints, LocateFixed, Mountain, Sparkles } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { fetchAllPlaces, getAttractionImage, type Attraction } from './tourismApi'
import { distance, type Mode, type Point } from './trips'
import { destination, inRegion } from './planning'
import { nearby } from './nearby'
import { today, useTravel } from './traveler'
import { OpenPlan, SmartResults, type Suggestions } from './SmartResults'
import { departure, smartApi, type Start } from './smart'
import './trips.css'

const themes = { nature: 'Природа', mountains: 'Горы', water: 'У воды', history: 'История',
  museum: 'Музеи', culture: 'Культура', wellness: 'Оздоровление' }
const modes = [['auto', 'На машине', Car], ['pedestrian', 'Пешком', Footprints]] as const
const allowances = [15, 30, 45, 60, 90, 120]

function Nearby({ places, start, mode, radius }: {
  places: Attraction[]; start: Start; mode: Mode; radius: number
}) {
  const items = nearby(places, start.origin, radius)
  const [limit, setLimit] = useState(8)
  return <>
    <h2>Рядом с вами · {items.length}</h2>
    <p>По прямой до места. Точный путь по дорогам откроется в конструкторе.</p>
    {!items.length && <p role="status">В этом радиусе нет мест с координатами. Расширьте поиск.</p>}
    <div className="smart-options">
      {items.slice(0, limit).map(({ place, metres }) => {
        const image = getAttractionImage(place)
        const point = destination(place, mode).point
        return <article key={place.id} className="smart-option">
          <header>
            {image && <img src={image} alt="" loading="lazy" />}
            <div><span className="section-label">{distance(metres)}</span>
              <h3><a href={'/places/' + place.slug}>{place.name} ↗</a></h3>
              <small>{place.region.name} · {place.category.name}</small>
            </div>
          </header>
          {point && <footer>{point.latitude === start.origin.latitude && point.longitude === start.origin.longitude
            ? <small>Вы у точки назначения</small>
            : <OpenPlan label="Построить путь" plan={{ name: place.name, travel_mode: mode,
              stops: [departure(start), { attraction_id: place.id }] }} />}</footer>}
        </article>
      })}
    </div>
    {limit < items.length && <button type="button" className="smart-more" onClick={() => setLimit(limit + 8)}>Показать ещё</button>}
  </>
}

function Preview({ near }: { near: boolean }) {
  return <div className="smart-preview">
    <span className="section-label">БАШКОРТОСТАН · ЮЖНЫЙ УРАЛ</span>
    <div><h2>{near ? 'Что посмотреть поблизости?' : 'Куда отправимся?'}</h2>
      <p>{near ? 'Разрешите разовый доступ к геопозиции, чтобы увидеть места от ближайших к дальним.'
        : 'Выберите интересы и время. Сравните до трёх поездок по дорогам и откройте понравившуюся в конструкторе.'}</p>
    </div>
    <a href="/credits">Юрактау · Ksenia borisova · CC BY-SA 4.0 ↗</a>
  </div>
}

export default function DiscoverPage() {
  const { data } = useTravel()
  const [near, setNear] = useState(location.hash === '#nearby')
  const [places, setPlaces] = useState<Attraction[]>()
  const [loadError, setLoadError] = useState(false)
  const [position, setPosition] = useState<Point>()
  const [locating, setLocating] = useState(false)
  const [customStart, setCustomStart] = useState(false)
  const [placeId, setPlaceId] = useState(0)
  const [filter, setFilter] = useState('')
  const [mode, setMode] = useState<Mode>('auto')
  const [radius, setRadius] = useState(10)
  const [interests, setInterests] = useState<string[]>([])
  const [result, setResult] = useState<Suggestions>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const output = useRef<HTMLElement>(null)
  const request = useRef<AbortController | null>(null)
  const starts = useMemo(() => (places ?? []).filter(p => p.latitude != null && p.longitude != null &&
    !/^(тест|test)/i.test(p.name) && (p.region.name + ' ' + p.name).toLowerCase().includes(filter.trim().toLowerCase())), [places, filter])
  const selected = starts.find(p => p.id === placeId) ?? starts.find(p => p.slug === 'gostiny-dvor-ufa') ?? starts[0]
  const start: Start | undefined = (near || customStart) && position
    ? { origin: position, name: 'Моё местоположение', geolocation: true }
    : !near && selected ? { origin: { latitude: selected.latitude!, longitude: selected.longitude! }, name: selected.name } : undefined

  useEffect(() => {
    const controller = new AbortController()
    fetchAllPlaces(controller.signal).then(setPlaces).catch(() => { if (!controller.signal.aborted) setLoadError(true) })
    const change = () => { setNear(location.hash === '#nearby'); setError(''); setResult(undefined)
      request.current?.abort(); setPending(false) }
    window.addEventListener('hashchange', change)
    return () => { controller.abort(); request.current?.abort(); window.removeEventListener('hashchange', change) }
  }, [])

  function clear() {
    setResult(undefined)
    setError('')
  }

  function locate() {
    clear()
    if (!navigator.geolocation) { setError('Геолокация недоступна в этом браузере.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false)
      if (!inRegion(coords)) {
        setError('Вы за пределами карты маршрутов. Для подбора поездки выберите старт в каталоге.')
        return
      }
      setPosition({ latitude: +coords.latitude.toFixed(6), longitude: +coords.longitude.toFixed(6) })
      setCustomStart(true)
    }, reason => {
      setLocating(false)
      setError(reason.code === 1 ? 'Разрешите геолокацию в браузере или выберите место старта в подборе.'
        : 'Не удалось определить ваше положение. Повторите попытку.')
    }, { timeout: 10000, maximumAge: 30000, enableHighAccuracy: true })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!start || pending || near) return
    const form = new FormData(event.currentTarget)
    const personal = form.has('personal') && data
    const controller = new AbortController()
    request.current = controller
    clear()
    setPending(true)
    const settings = { origin: start.origin, mode, interests, day: form.get('day'),
      minutes: Math.round(Number(form.get('hours')) * 60), party: form.get('party'), fitness: form.get('fitness'),
      allowance: Number(form.get('allowance')), budget: form.get('budget') === '' ? null : Number(form.get('budget')),
      pets: form.has('pets'), mobility: form.has('mobility'), return_home: form.has('return_home'),
      favorites: personal ? personal.favorites : [], visited: personal ? personal.visited : [],
      wanted: personal ? personal.wanted : [] }
    const timer = window.setTimeout(() => controller.abort('timeout'), 30000)
    try {
      const response = await fetch(smartApi + '/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings), signal: controller.signal })
      const value = await response.json()
      if (!response.ok) throw new Error(typeof value.detail === 'string' ? value.detail : 'Проверьте параметры поездки и дату.')
      if (!controller.signal.aborted) setResult({ ...start, mode, return_home: settings.return_home, routes: value.routes })
    } catch (reason) {
      if (controller.signal.reason === 'timeout') setError('Расчёт занял слишком много времени. Попробуйте ещё раз.')
      else if (!controller.signal.aborted) setError(reason instanceof Error && !(reason instanceof TypeError) &&
        !(reason instanceof SyntaxError) ? reason.message : 'Сервис подбора недоступен. Повторите попытку.')
    } finally {
      clearTimeout(timer)
      if (request.current === controller) {
        setPending(false)
        if (!controller.signal.aborted && (innerWidth <= 880 || (output.current?.getBoundingClientRect().top ?? 0) < 0)) {
          requestAnimationFrame(() => output.current?.scrollIntoView({ block: 'start' }))
        }
      }
    }
  }

  return <main className="trip-page discover">
    <header className="place-page-header">
      <a className="logo" href="/" aria-label="БашГид"><span className="logo-icon"><Mountain size={24} /></span>
        <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span></a>
      <div className="header-tools"><a className="inline-link" href="/routes/mine">Мои маршруты</a><ThemeToggle /></div>
    </header>
    <div className="trip-body">
      <a href="/#route-list" className="trip-back"><ArrowLeft size={16} />Все маршруты</a>
      <div className="trip-title">
        <div><span className="section-label">УМНЫЙ БАШГИД</span><h1>{near ? 'Рядом со мной' : 'Подобрать путешествие'}</h1></div>
        <nav className="smart-tabs" aria-label="Режим подбора">
          <a href="#plan" aria-current={!near ? 'page' : undefined}><Sparkles size={16} />Подбор</a>
          <a href="#nearby" aria-current={near ? 'page' : undefined}><Compass size={16} />Рядом со мной</a>
        </nav>
      </div>
      {loadError ? <p role="alert">Каталог недоступен. <a href={location.href}>Повторить</a></p>
        : !places ? <p role="status">Загружаем каталог…</p>
        : <div className="smart-layout">
          <form className="trip-panel" onSubmit={submit} onChange={clear}>
            <fieldset disabled={pending || locating} className="smart-fields">
              {!near && !customStart && <>
                <label>Город, район или место<input type="search" placeholder="Поиск по каталогу" value={filter}
                  onChange={e => { setFilter(e.target.value); setPlaceId(0) }} /></label>
                <label>Точка отправления<select value={selected?.id ?? ''} onChange={e => setPlaceId(Number(e.target.value))}>
                  {!starts.length && <option value="">Нет совпадений</option>}
                  {starts.map(p => <option key={p.id} value={p.id}>{p.name} · {p.region.name}</option>)}
                </select></label>
              </>}
              <div>
                {start?.geolocation && <small>{start.origin.latitude}, {start.origin.longitude}</small>}
                <button type="button" className="smart-locate" onClick={locate}>
                  <LocateFixed size={17} />{locating ? 'Определяем…' : position ? 'Обновить позицию' : 'Использовать геопозицию'}
                </button>
                {!near && customStart && <button type="button" onClick={() => { setCustomStart(false); clear() }}>Выбрать из каталога</button>}
                {(near || customStart) && <small>Координаты войдут в маршрут и будут видны при отправке ссылки.</small>}
              </div>
              <div className="trip-mode" role="group" aria-label="Способ передвижения">
                {modes.map(([key, label, Icon]) => <button type="button" key={key} aria-pressed={mode === key}
                  onClick={() => { clear(); setMode(key) }}><Icon size={16} />{label}</button>)}
              </div>
              {near ? <div>Радиус поиска<div className="smart-chips">
                {[5, 10, 25, 50, 100].map(n => <button type="button" key={n} aria-pressed={n === radius}
                  onClick={() => setRadius(n)}>{n} км</button>)}
              </div></div> : <>
                <div className="smart-pair">
                  <label>Дата поездки<input type="date" required name="day" min={today()} defaultValue={today()} /></label>
                  <label>Время, ч<input type="number" required min=".5" max="24" step=".5" name="hours" defaultValue="8" /></label>
                  <label>Компания<select name="party"><option value="solo">Один</option><option value="couple">Вдвоём</option>
                    <option value="family">С детьми</option><option value="friends">С друзьями</option></select></label>
                  <label>Подготовка<select name="fitness" defaultValue="moderate"><option value="easy">Начальная</option>
                    <option value="moderate">Средняя</option><option value="hard">Высокая</option></select></label>
                  <label>На билеты, ₽<input type="number" min="0" max="1000000" name="budget" placeholder="Без лимита" /></label>
                  <label>Осмотр, мин<select name="allowance" defaultValue="45">{allowances.map(n => <option key={n}>{n}</option>)}</select></label>
                </div>
                <small>Бюджет на одного взрослого без транспорта и еды. Время осмотра из формы используем только там, где нет данных.</small>
                <div>Интересы<div className="smart-chips">
                  {Object.entries(themes).map(([key, title]) => <button type="button" key={key} aria-pressed={interests.includes(key)}
                    onClick={() => { clear(); setInterests(items => items.includes(key) ? items.filter(t => t !== key) : [...items, key]) }}>{title}</button>)}
                </div></div>
                <label className="smart-check"><input type="checkbox" name="return_home" defaultChecked />Вернуться к старту</label>
                <label className="smart-check"><input type="checkbox" name="pets" />Со мной питомец</label>
                <label className="smart-check"><input type="checkbox" name="mobility" />Нужна доступная среда</label>
                {data && <label className="smart-check"><input type="checkbox" name="personal" defaultChecked />
                  Учесть избранное и планы, исключить посещённые места</label>}
                <button type="submit" className="button-primary" disabled={!start}>{pending ? 'Проверяем дороги…' : 'Подобрать путешествие'} <ArrowRight size={16} /></button>
              </>}
            </fieldset>
            {error && <p role="alert">{error}</p>}
          </form>
          <section ref={output} aria-label="Результаты подбора" aria-live="polite">
            {near && start ? <Nearby key={radius} start={start} mode={mode} places={places} radius={radius} />
              : pending ? <p role="status">Сравниваем поездки по времени и расстоянию…</p>
              : result ? result.routes.length ? <>
                <h2>Ваши варианты</h2>
                <p>Старт · {result.name}. Проверьте часы работы и условия посещения. Неизвестные цены и подходы от дороги в расчёт не входят.</p>
                <SmartResults trip={result} />
              </> : <p>Не нашли поездку с такими условиями. Увеличьте время, смените интересы или точку старта.</p>
              : <Preview near={near} />}
          </section>
        </div>}
    </div>
  </main>
}
