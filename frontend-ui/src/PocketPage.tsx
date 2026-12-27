import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Download, MapPin, Mountain, Route, Smartphone, Trash2, WifiOff } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { TripMap } from './TripMap'
import { ExportTrack } from './TripTools'
import { VisitorDetails } from './VisitorInfo'
import { distance, duration } from './trips'
import { tripTime } from './planning'
import { eraseSnapshot, listSnapshots, type Snapshot } from './pocketStore'
import './pocket.css'
import { clock, rub } from './journeys'
import { calendar, downloadCalendar } from './journeyExport'
import { listRuns, persist, runUrl, type LocalRun } from './roadStore'

function Runs() {
  const [runs, setRuns] = useState<LocalRun[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    const refresh = () => { listRuns().then(setRuns).catch(() => setError('Не удалось открыть поездки.')) }
    refresh()
    window.addEventListener('pageshow', refresh)
    return () => window.removeEventListener('pageshow', refresh)
  }, [])
  async function remove(item: LocalRun) {
    if (!confirm((item.dirty ? 'Есть неотправленные изменения! ' : '') + 'Удалить с устройства поездку и GPS-трек? Несинхронизированные данные будут потеряны.')) return
    try {
      await persist(item, item.stamp, true)
      setRuns(runs.filter(r => r.key !== item.key))
    } catch (e) { setError((e as Error).message) }
  }
  return <>{error && <p role="alert">{error}</p>}{!!runs.length && <h2>БашГид в пути</h2>}
    {runs.map(r => <section className="entry" key={r.key}>
      <a href={runUrl(r.key)}><Route /><div><strong>{r.state.name}</strong>
        <small>{r.state.finished ? 'Итоги' : r.state.paused ? 'На паузе' : 'День ' + (r.state.day+1)} · {r.state.started}
          {r.dirty && ' · Есть несинхронизированные изменения'}</small></div></a>
      <button className="remove" aria-label={'Удалить поездку ' + r.state.name} onClick={() => remove(r)}><Trash2 size={16} /></button>
    </section>)}</>
}

type Prompt = Event & { prompt: () => Promise<void> }
const dateTime = (time: number) => new Date(time).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
const size = (bytes: number) => bytes < 1048576 ? Math.ceil(bytes / 1024) + ' КБ' : (bytes / 1048576).toFixed(1) + ' МБ'

function Install() {
  const [prompt, setPrompt] = useState<Prompt>()
  const [installed, setInstalled] = useState(matchMedia('(display-mode: standalone)').matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone)
  useEffect(() => {
    if (location.hash === '#install') document.getElementById('install')?.scrollIntoView()
    const offer = (event: Event) => { event.preventDefault(); setPrompt(event as Prompt) }
    const complete = () => setInstalled(true)
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', complete)
    return () => {
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', complete)
    }
  }, [])
  if (installed) return null
  return <section className="install" id="install">
    <Smartphone size={26} />
    <div><h2>БашГид на телефоне</h2>
      <p>В Safari на iPhone откройте «Поделиться» → «На экран Домой». В Chrome на Android откройте меню и выберите «Добавить на главный экран».</p>
      <p>После установки откройте приложение с экрана телефона и сохраните нужные места в нём до поездки.</p>
      {prompt && <button onClick={async () => { setPrompt(undefined); await prompt.prompt() }}>Установить БашГид</button>}
    </div>
  </section>
}

function Cover({ photo }: { photo: Blob }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(photo)
    if (image.current) image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [photo])
  return <img ref={image} className="cover" alt="" />
}

function Place({ item }: { item: Extract<Snapshot, { kind: 'place' }> }) {
  const { place: p, photo } = item
  const rows = [
    ['Адрес', p.address], ['Режим работы', p.opening_hours], ['Стоимость', p.ticket_price],
    ['Время на месте', p.duration_minutes && duration(p.duration_minutes * 60)], ['Сезон', p.best_season],
    ['Телефон', p.phone], ['Как добраться', p.access_info], ['Транспорт', p.public_transport], ['Парковка', p.parking_info],
    ['Парковка · координаты', p.parking_latitude && [p.parking_latitude, p.parking_longitude].join(', ')],
    ['Начало тропы', p.trailhead_latitude && [p.trailhead_latitude, p.trailhead_longitude].join(', ')],
  ]
  return <>
    <p>{p.region.name} · {p.category.name}</p>
    {photo && <><Cover photo={photo} />
      {p.photo_credit && <small>Фото · <a href={p.photo_credit.source}>{p.photo_credit.author}</a> · <a href={p.photo_credit.license_url}>{p.photo_credit.license}</a></small>}
    </>}
    <p>{p.description || p.short_description}</p>
    {p.latitude != null && p.longitude != null && <div className="coordinates"><MapPin size={18} />{p.latitude}, {p.longitude}</div>}
    {p.coordinate_note && <p>{p.coordinate_note}</p>}
    <dl>
      {rows.map(([key, value]) => value != null && value !== '' && <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
      {p.visit_info && <VisitorDetails info={p.visit_info} />}
    </dl>
    {!!p.facts?.length && <ul>{p.facts.map(f => <li key={f}>{f}</li>)}</ul>}
  </>
}

function Trail({ item }: { item: Extract<Snapshot, { kind: 'route' }> }) {
  const { visits, result, name, mode } = item
  const time = tripTime(visits, result.route.duration)
  return <>
    <div className="metrics">
      <span>{mode === 'auto' ? 'На машине' : 'Пешком'} · {distance(result.route.distance)}</span>
      <span>В пути ≈ {duration(result.route.duration)}</span>
      <span>Всего {time.missing ? 'от' : '≈'} {duration(time.total)}</span>
    </div>
    <TripMap visits={visits} result={result} offline />
    <small>Схема трека без подложки. Север сверху. Оранжевые точки обозначают участки дороги более чем в 75 м от метки.</small>
    <ExportTrack visits={visits} name={name} result={result} />
    <ol>{visits.map((v, i) => {
      const leg = result.route.legs[i - 1]
      const gap = result.waypoints[i].distance
      return <li key={i}>
        {leg && <small>До остановки · {distance(leg.distance)} · {duration(leg.duration)}</small>}
        <strong>{v.name || 'Без названия'}</strong>
        <span>{v.access && v.access + ' · '}{v.point?.latitude}, {v.point?.longitude}</span>
        {gap > 75 && <small>До дороги {distance(gap)} по прямой</small>}
        {v.minutes != null && v.minutes > 0 && <small>На месте · {duration(v.minutes * 60)}</small>}
        {v.place?.address && <small>{v.place.address}</small>}
        {v.place?.visit_info?.restrictions && <small>{v.place.visit_info.restrictions}</small>}
      </li>
    })}</ol>
  </>
}

function JourneyCopy({ item }: { item: Extract<Snapshot, { kind: 'journey' }> }) {
  const { plan, summary } = item
  return <>
    <p>Время Уфы · {distance(summary.metres)} · {rub(summary.total)} на группу · {rub(summary.total / plan.people)} на человека</p>
    <p>Топливо {rub(summary.amounts.fuel)} · Билеты {rub(summary.amounts.tickets)} · Ночлег {rub(summary.amounts.lodging)} · Еда {rub(summary.amounts.meals)} · Прочее {rub(summary.amounts.other)}</p>
    {summary.warnings.map(w => <p key={w}>{w}</p>)}
    {summary.days.some(day => day.rows.length) && <button onClick={() => downloadCalendar(calendar(plan, summary, item.key))}>Календарь ICS</button>}
    {summary.days.map(day => <section key={day.date}>
      <h2>День {day.index+1} · {new Date(day.date + 'T12:00:00').toLocaleDateString('ru-RU')}</h2>
      <p>{day.time} · {day.origin?.name ?? 'Начало дня'}</p>
      {day.warnings.map(w => <p key={w}>{w}</p>)}
      <ol>{day.rows.map((r,i) => <li key={i}><strong>{clock(r.start)}–{clock(r.end)} · {r.name}</strong>
        {r.venue && <small>{r.venue}</small>}{r.road && <small>{distance(r.road.distance)} · {duration(r.road.duration)}</small>}
        {r.issues.map((issue,n) => <small key={n}>{issue}</small>)}</li>)}</ol>
      {day.result && <><TripMap visits={day.visits} result={day.result} offline />
        <ExportTrack visits={day.visits} result={day.result} name={item.name + ' · ' + day.date} /></>}
    </section>)}
    {!!plan.checklist.length && <><h2>Список вещей</h2>
      {plan.checklist.map((t,i) => <p key={i}>{t.done ? '✓' : '○'} {t.title}</p>)}</>}
  </>
}

export default function Pocket() {
  const [items, setItems] = useState<Snapshot[]>()
  const [error, setError] = useState('')
  // At any other URL this entry point was served after a failed navigation.
  // A connected network adapter alone does not imply the guide is reachable.
  const [online, setOnline] = useState(navigator.onLine && location.pathname === '/pocket.html')
  const [hash, setHash] = useState(location.hash.slice(1))
  const [filter, setFilter] = useState('all')
  const direct = location.pathname !== '/pocket.html' && location.pathname !== '/'
  const selected = hash ? items?.find(i => i.key === hash)
    : direct ? items?.find(i => i.url === location.pathname.replace(/\/$/, '')) : undefined
  useEffect(() => {
    const refresh = () => listSnapshots().then(data => setItems(data.sort((a,b) => b.saved - a.saved)))
      .catch(() => setError('Браузер не открыл хранилище. Проверьте доступ к данным сайта.'))
    const network = () => setOnline(navigator.onLine)
    const change = () => { setHash(location.hash.slice(1)); window.scrollTo(0,0) }
    void refresh()
    window.addEventListener('pageshow', refresh)
    window.addEventListener('hashchange', change)
    window.addEventListener('offline', network)
    window.addEventListener('online', network)
    return () => {
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('hashchange', change)
      window.removeEventListener('offline', network)
      window.removeEventListener('online', network)
    }
  }, [])

  async function remove(item: Snapshot) {
    if (!confirm('Удалить с устройства «' + item.name + '»? Оригинал в БашГиде сохранится.')) return
    try {
      await eraseSnapshot(item.key)
      setItems(old => old?.filter(i => i.key !== item.key))
      if (selected) location.replace('/pocket.html')
    } catch { setError('Не удалось удалить загрузку. Попробуйте ещё раз.') }
  }

  const visible = items?.filter(i => filter === 'all' || i.kind === filter)
  return <>
    <header><a href="/" className="brand"><Mountain size={25} />БашГид</a>
      <div>{!online && <span><WifiOff size={15} /> Без сети</span>}<ThemeToggle /></div></header>
    <main>
      {(selected || direct || online) && <a className="back" href={selected || direct ? '/pocket.html' : '/'}><ArrowLeft size={16} />
        {selected || direct ? 'Все загрузки' : 'На главную'}</a>}
      {error && <p role="alert">{error}</p>}
      {!items ? !error && <p role="status">Открываем загрузки…</p> : selected ? <article>
        <span className="eyebrow">НА УСТРОЙСТВЕ · {dateTime(selected.saved)}</span>
        <h1>{selected.name}</h1>
        {selected.kind === 'place' ? <Place item={selected} /> : selected.kind === 'journey'
          ? <JourneyCopy item={selected} /> : <Trail item={selected} />}
        <footer>{selected.url && online && <a href={selected.url}>Открыть оригинал <ArrowUpRight size={16} /></a>}
          <button className="remove" onClick={() => remove(selected)}><Trash2 size={16} />Удалить с устройства</button></footer>
      </article> : <>
        <span className="eyebrow">БАШГИД В КАРМАНЕ</span>
        <h1>Загрузки</h1>
        {direct && <p>Страница недоступна. Ниже — сохранённые на устройстве копии.</p>}
        <p>Места, треки и путешествия доступны в этом браузере даже после выхода из аккаунта. При очистке данных сайта они удалятся.</p>
        <Runs />
        {items.length > 0 ? <>
          <div className="filters">{[['all','Все'],['place','Места'],['route','Маршруты'],['journey','Путешествия']].map(([key,label]) =>
            <button key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}>{label}</button>)}
            <small>Занято ≈ {size(items.reduce((n,i) => n + i.bytes, 0))}</small>
          </div>
          {visible?.map(item => <section key={item.key} className="entry">
            <a href={'/pocket.html#' + item.key}>{item.kind === 'place' ? <MapPin /> : <Route />}
              <div><strong>{item.name}</strong>
                <small>{item.kind === 'place' ? item.place.region.name : item.kind === 'journey' ? 'Дней · ' + item.plan.days.length : distance(item.result.route.distance)} · {dateTime(item.saved)} · {size(item.bytes)}</small>
              </div>
            </a>
            <button className="remove" aria-label={'Удалить ' + item.name} onClick={() => remove(item)}><Trash2 size={18} /></button>
          </section>)}
          {!visible?.length && <p>В этой категории пока нет загрузок.</p>}
        </> : <section className="empty">
          <Download size={28} /><h2>Подготовьтесь к поездке</h2>
          <p>Откройте карточку места или постройте маршрут и нажмите «Сохранить без сети». Перед выездом проверьте загрузки здесь.</p>
          {online && <div className="filters"><a href="/#places">Выбрать место ↗</a><a href="/#route-list">Найти маршрут ↗</a></div>}
        </section>}
        <Install />
      </>}
    </main>
  </>
}
