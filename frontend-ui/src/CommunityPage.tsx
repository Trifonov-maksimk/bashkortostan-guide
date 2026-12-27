import { useEffect, useState } from 'react'
import { ArrowLeft, BookOpen, MapPin, Mountain, UserPlus } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { VideoLibrary } from './VideoLibrary'
import { FeedbackButton, NoticeBell } from './FeedbackButton'
import { placeUrl, visitDate, type Visit } from './traveler'
import { community, loadCommunity, type Account, type Author, type Community, type Story } from './community'
import './trips.css'
import './community.css'

const tabs = { latest: 'Все рассказы', videos: 'Видео', feed: 'Подписки', people: 'Путешественники', me: 'Мой профиль' }
const params = new URLSearchParams(location.search)
const choice = params.get('tab') ?? ''
const login = '/login?return=' + encodeURIComponent(location.pathname + location.search)
const profileUrl = (a: Author) => '/community/' + a.slug
const offset = Math.max(0, Math.trunc(Number(params.get('offset')) || 0))
function page(delta: number) {
  const q = new URLSearchParams(params)
  q.set('offset', String(offset + delta))
  return '?' + q
}

function Byline({ author }: { author: Author }) {
  return <a className="story-byline" href={profileUrl(author)}>
    <span aria-hidden="true">{Array.from(author.name)[0]}</span>{author.name}
  </a>
}

function Card({ story }: { story: Story }) {
  return <article className="trip-panel story">
    <div className="community-row"><Byline author={story.author} />
      <small>{new Date(story.created_at).toLocaleDateString('ru-RU', { day:'numeric', month:'long', year:'numeric' })}</small></div>
    <h2>{story.slug ? <a href={placeUrl(story.slug)}><MapPin size={19} /> {story.place}</a> : story.place}</h2>
    <p>{story.body}</p>
    <FeedbackButton kind="story" target={story.id}/>
  </article>
}

type Change = (path: string, method: string, message: string, data?: unknown) => Promise<boolean>

function Settings({ me, visits, change }: { me: Account; visits: Visit[]; change: Change }) {
  const [name, setName] = useState(me.profile?.name ?? '')
  const [about, setAbout] = useState(me.profile?.about ?? '')
  const [visible, setVisible] = useState(me.profile?.public ?? false)
  const [visit, setVisit] = useState(params.has('visit') ? Number(params.get('visit')) : visits[0]?.id)
  const available = visits.some(v => v.id === visit)
  const post = me.stories.find(s => s.visit_id === visit)
  const [body, setBody] = useState(post?.body ?? '')
  const opened = me.profile?.public
  return <div className="community-layout">
    <div><section className="trip-panel">
      <h2>{opened ? 'Профиль открыт' : 'Профиль закрыт'}</h2>
      <p>Представьтесь своим именем или псевдонимом. Профиль можно открыть всем, включая гостей сайта.</p>
      <label className="trip-field">Имя в сообществе<input maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="trip-field">О себе<textarea maxLength={500} rows={4} value={about} onChange={e => setAbout(e.target.value)} /></label>
      <label className="community-switch"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} /> Открыть профиль и рассказы</label>
      <p>Когда профиль закрыт, рассказы скрыты. При повторном открытии они снова появятся в ленте.</p>
      <button className="button-primary" disabled={name.trim().length < 2}
        onClick={() => change('/me', 'PATCH', 'Профиль сохранён.', { name, about, public: visible })}>Сохранить профиль</button>
      {me.profile?.public && <p><a className="inline-link" href={profileUrl(me.profile)}>Как меня видят другие ↗</a></p>}
    </section></div>
    <div className="community-stack">
      <section className="trip-panel"><h2>Рассказать о месте</h2>
        <p>В рассказ попадут название места и текст, который вы напишете здесь. Личные заметки, фотографии и дата посещения останутся в дневнике.</p>
        {!opened ? <strong>Откройте профиль и сохраните его, чтобы публиковать рассказы.</strong> :
          !visits.length ? <a className="inline-link" href="/account">Сначала добавьте посещение в дневник ↗</a> : <>
            <label className="trip-field">Запись дневника<select value={available ? visit : ''} onChange={e => {
              const id = Number(e.target.value)
              setVisit(id); setBody(me.stories.find(s => s.visit_id === id)?.body ?? '')
            }}>{!available && <option value="" disabled>Выберите доступное посещение</option>}
              {visits.map(v => <option key={v.id} value={v.id}>{v.name} · {visitDate(v.visited_on)}</option>)}</select></label>
            <label className="trip-field">Текст для всех<textarea maxLength={2000} rows={6} value={body} onChange={e => setBody(e.target.value)}
              placeholder="Что запомнилось? Что посоветуете другим путешественникам?" /></label>
            {post?.hidden && <p>Модератор скрыл рассказ. Публикация недоступна.</p>}
            <div className="community-row"><button className="button-primary" disabled={post?.hidden || !available || body.trim().length < 2 || body.trim() === post?.body}
              onClick={() => change('/stories/' + visit, 'POST', 'Рассказ опубликован.', { body })}>{post ? 'Обновить рассказ' : 'Опубликовать'}</button>
              <small>{body.length} / 2000</small></div>
          </>}
      </section>
      {me.stories.map(s => <section className="trip-panel story" key={s.id}>
        <small>{s.hidden ? 'Скрыто модератором' : opened && s.slug ? 'Опубликовано' : 'Скрыто'}</small>
        <h2>{s.place}</h2><p>{s.body}</p>
        <div className="community-row">
          {opened && s.slug && !s.hidden && <a className="inline-link" href={'/community?tab=me&visit=' + s.visit_id}>Изменить</a>}
          <button onClick={async () => {
            if (!confirm('Удалить рассказ из сообщества? Запись в дневнике сохранится.')) return
            const removed = await change('/stories/' + s.visit_id, 'DELETE', 'Рассказ снят с публикации.')
            if (removed && visit === s.visit_id) setBody('')
          }}>Снять с публикации</button>
        </div>
      </section>)}
    </div>
  </div>
}

function Board({ data, tab, change }: { data: Community; tab: string; change: Change }) {
  const { me, profile, people, stories } = data
  const [query, setQuery] = useState('')
  function follow(author: Author) {
    if (me?.profile?.slug === author.slug) return <a className="inline-link" href="/community?tab=me">Мой профиль</a>
    if (!me) return <a className="inline-link" href={login}>Войти и подписаться ↗</a>
    const active = me.following.some(a => a.slug === author.slug)
    return <button onClick={() => change('/subscriptions/' + author.slug, active ? 'DELETE' : 'POST',
      active ? 'Подписка отменена.' : 'Новые рассказы появятся в подписках.')}>
      {!active && <UserPlus size={16} />}{active ? 'Отписаться' : 'Подписаться'}</button>
  }
  if (!me && (tab === 'me' || tab === 'feed')) return <section className="trip-panel">
    <h2>{tab === 'feed' ? 'Соберите свою ленту' : 'Поделитесь впечатлениями'}</h2>
    <p>Войдите, чтобы подписываться на авторов и публиковать рассказы. Ваш дневник останется закрытым.</p>
    <a className="button-primary" href={login}>Войти в аккаунт</a>
  </section>
  if (tab === 'me' && me) return <Settings me={me} visits={data.visits} change={change} />
  if (tab === 'people') {
    const results = people.filter(a => a.name.toLowerCase().includes(query.toLowerCase().trim()))
    return <><label className="trip-field community-search">Найти путешественника<input type="search" value={query} placeholder="Имя или псевдоним" onChange={e => setQuery(e.target.value)} /></label>
      {!results.length && <p>{people.length ? 'По этому имени никого не нашли.' : 'Открытых профилей пока нет.'}</p>}
      <div className="community-people">{results.map(a => <section className="trip-panel" key={a.slug}>
        <Byline author={a} /><p>{a.about}</p>{follow(a)}</section>)}</div></>
  }
  return <div className="community-layout">
    <aside className="community-stack">
      {profile ? <section className="trip-panel"><Byline author={profile} /><p>{profile.about}</p>{follow(profile)}</section> :
        <section className="trip-panel community-intro"><BookOpen size={26} />
          <h2>Ваш Башкортостан</h2><p>Расскажите о любимой тропе, смотровой площадке или маленьком музее. Выберите место из своего дневника и напишите о нём.</p>
          <a className="button-primary" href="/community?tab=me">Написать рассказ</a></section>}
      {tab === 'feed' && me && <section className="trip-panel"><h2>Читаю · {me.following.length}</h2>
        {me.following.map(a => <div className="community-row" key={a.slug}><Byline author={a} />{follow(a)}</div>)}
        <a className="inline-link" href="/community?tab=people">Найти авторов ↗</a></section>}
      <a className="inline-link" href="/journeys">Мои путешествия ↗</a>
    </aside>
    <div className="community-stack">
      {!stories.length && <section className="trip-panel"><h2>{offset ? 'Вы прочитали все рассказы' : 'Здесь пока нет рассказов'}</h2>
        <p>{profile ? 'У автора пока нет других открытых публикаций.' : tab === 'feed' ? 'Здесь появятся публикации авторов, на которых вы подписались.' :
          'Здесь появятся первые истории путешественников. А пока можно выбрать маршрут для следующей поездки.'}</p>
        {!profile && <a className="inline-link" href={tab === 'feed' ? '/community?tab=people' : '/discover'}>{tab === 'feed' ? 'Выбрать авторов' : 'Подобрать поездку'} ↗</a>}</section>}
      {stories.map(s => <Card key={s.id} story={s} />)}
      <div className="community-row">{offset > 0 && <a href={page(-Math.min(offset,20))}>← Новее</a>}
        {stories.length === 20 && <a href={page(20)}>Раньше →</a>}</div>
    </div>
  </div>
}

export default function CommunityPage({ slug }: { slug?: string }) {
  const tab = slug ? 'profile' : Object.hasOwn(tabs, choice) ? choice : 'latest'
  const [data, setData] = useState<Community>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (tab === 'videos') return
    const ctrl = new AbortController()
    loadCommunity(tab, slug, offset, ctrl.signal).then(setData).catch(e => { if (!ctrl.signal.aborted) setError(e.message) })
    return () => ctrl.abort()
  }, [tab, slug])
  const change: Change = async (path, method, message, body) => {
    setBusy(true); setNotice(''); setError('')
    try {
      await community(path, method, body)
      setData(await loadCommunity(tab, slug, offset, new AbortController().signal))
      setNotice(message)
      return true
    } catch (e) { setError((e as Error).message); return false }
    finally { setBusy(false); window.scrollTo(0,0) }
  }
  return <main className="trip-page community">
    <header className="place-page-header"><a className="logo" href="/" aria-label="БашГид"><span className="logo-icon"><Mountain size={24} /></span>
      <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span></a>
      <div className="header-tools">{data?.me && <NoticeBell />}<a className="inline-link" href="/account">Кабинет</a><ThemeToggle /></div></header>
    <div className="trip-body">
      <a className="trip-back" href={slug ? '/community' : '/'}><ArrowLeft size={16} />{slug ? 'Все рассказы' : 'На главную'}</a>
      <div className="trip-title"><div><span className="section-label">СООБЩЕСТВО</span><h1>{data?.profile?.name ?? 'БашГид объединяет'}</h1></div></div>
      <nav className="community-nav" aria-label="Сообщество">{Object.entries(tabs).map(([id,label]) =>
        <a key={id} aria-current={tab === id ? 'page' : undefined} href={id === 'latest' ? '/community' : '/community?tab=' + id}>{label}</a>)}</nav>
      {error && <p role="alert">{error} <a className="inline-link" href={location.href}>Обновить</a></p>}
      {tab === 'videos' ? <VideoLibrary mode="feed" /> :
        <div role="status">{busy ? 'Сохраняем…' : notice || (!data && !error ? 'Загружаем…' : '')}</div>}
      {data && <div inert={busy}><Board data={data} tab={tab} change={change} /></div>}
    </div>
  </main>
}
