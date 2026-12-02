import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Clock3,
  Compass,
  MapPin,
  Mountain,
  Ticket,
} from 'lucide-react'
import { fetchAttractionBySlug, getAttractionImage, submitComment, type Attraction } from './tourismApi'

function formatDuration(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours && rest) return hours + ' ч ' + rest + ' мин'
  if (hours) return hours + ' ч'
  return rest + ' мин'
}

function getMapUrl(attraction: Attraction): string | null {
  if (attraction.latitude == null || attraction.longitude == null) return null
  return 'https://www.openstreetmap.org/?mlat='
    + attraction.latitude
    + '&mlon='
    + attraction.longitude
    + '#map=13/'
    + attraction.latitude
    + '/'
    + attraction.longitude
}

export function AttractionPage({ slug }: { slug: string }) {
  const [attraction, setAttraction] = useState<Attraction | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'not-found' | 'request-failed' | null>(null)
  const [comment, setComment] = useState('')
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentMessage, setCommentMessage] = useState('')
  const [commentError, setCommentError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    fetchAttractionBySlug(slug, controller.signal)
      .then((item) => setAttraction(item))
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setAttraction(null)
        setError(reason instanceof Error && reason.message === 'not-found'
          ? 'not-found'
          : 'request-failed')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [slug])

  useEffect(() => {
    document.title = attraction
      ? attraction.name + ' — Башкортостан'
      : 'Туристические места Башкортостана'
    return () => { document.title = 'Башкортостан — территория открытий' }
  }, [attraction])

  if (loading) {
    return (
      <main className="place-page">
        <div className="place-page-state" role="status">Загружаем страницу места…</div>
      </main>
    )
  }

  if (!attraction || error) {
    return (
      <main className="place-page">
        <header className="place-page-header">
          <a className="logo" href="/" aria-label="Башкортостан — на главную">
            <span className="logo-icon"><Mountain size={25} /></span>
            <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span>
          </a>
        </header>
        <section className="place-page-state place-page-error" role="alert">
          <span className="section-label">{error === 'not-found' ? 'МЕСТО НЕ НАЙДЕНО' : 'КАТАЛОГ НЕДОСТУПЕН'}</span>
          <h1>{error === 'not-found' ? 'Такого места пока нет.' : 'Не удалось загрузить страницу.'}</h1>
          <p>
            {error === 'not-found'
              ? 'Проверьте ссылку или вернитесь к каталогу достопримечательностей.'
              : 'Попробуйте обновить страницу чуть позже.'}
          </p>
          <a className="button-primary" href="/#places">
            <ArrowLeft size={17} /> Все туристические места
          </a>
        </section>
      </main>
    )
  }

  const image = getAttractionImage(attraction)
  const mapUrl = getMapUrl(attraction)
  const duration = formatDuration(attraction.duration_minutes)
  const description = attraction.description || attraction.short_description

  const handleCommentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCommentBusy(true)
    setCommentMessage('')
    setCommentError('')
    try {
      await submitComment(attraction.id, comment.trim())
      setComment('')
      setCommentMessage('Спасибо! Комментарий отправлен на проверку.')
    } catch (reason) {
      setCommentError(reason instanceof Error ? reason.message : 'Не удалось отправить комментарий.')
    } finally {
      setCommentBusy(false)
    }
  }

  return (
    <main className="place-page">
      <header className="place-page-header">
        <a className="logo" href="/" aria-label="Башкортостан — на главную">
          <span className="logo-icon"><Mountain size={25} /></span>
          <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span>
        </a>
        <nav className="place-page-nav" aria-label="Основная навигация">
          <a href="/#places">Места</a>
          <a href="/#district-map">Карта районов</a>
          <a href="/login">Личный кабинет</a>
        </nav>
      </header>

      <nav className="place-breadcrumbs" aria-label="Навигационная цепочка">
        <a href="/#places">Все места</a>
        <span aria-hidden="true">/</span>
        <span>{attraction.name}</span>
      </nav>

      <section className="place-detail-hero">
        <div className="place-detail-image">
          {image
            ? <img src={image} alt={attraction.name} fetchPriority="high" />
            : <div className="place-detail-image-placeholder">
                <Mountain size={54} />
                <span>Фотография скоро появится</span>
              </div>}
          <span className="place-detail-image-caption">
            <MapPin size={15} /> {attraction.region.name}
          </span>
        </div>
        <div className="place-detail-heading">
          <span className="section-label">{attraction.category.name}</span>
          <h1>{attraction.name}</h1>
          <p>{attraction.short_description}</p>
          <a className="button-primary" href="#about-place">
            Об объекте <ArrowUpRight size={17} />
          </a>
        </div>
      </section>

      <section className="place-detail-content section" id="about-place">
        <div className="place-detail-copy">
          <span className="section-label">ИСТОРИЯ И ВПЕЧАТЛЕНИЯ</span>
          <h2>Откройте <em>это место</em></h2>
          <p>{description}</p>
          {attraction.address && (
            <p className="place-detail-address"><MapPin size={17} />{attraction.address}</p>
          )}
          {mapUrl && (
            <a className="inline-link" href={mapUrl} target="_blank" rel="noreferrer">
              Открыть координаты на OpenStreetMap <ArrowUpRight size={16} />
            </a>
          )}
        </div>

        <aside className="place-visit-card" aria-label="Информация для посещения">
          <span className="section-label">ПЛАНИРУЙТЕ ПОЕЗДКУ</span>
          <h2>Перед визитом</h2>
          <dl>
            {duration && (
              <div><dt><Clock3 size={16} /> Время на посещение</dt><dd>{duration}</dd></div>
            )}
            {attraction.best_season && (
              <div><dt><Compass size={16} /> Лучший сезон</dt><dd>{attraction.best_season}</dd></div>
            )}
            {attraction.opening_hours && (
              <div><dt><Clock3 size={16} /> Режим работы</dt><dd>{attraction.opening_hours}</dd></div>
            )}
            {attraction.ticket_price && (
              <div><dt><Ticket size={16} /> Стоимость</dt><dd>{attraction.ticket_price}</dd></div>
            )}
            {attraction.latitude != null && attraction.longitude != null && (
              <div>
                <dt><MapPin size={16} /> Координаты</dt>
                <dd>{attraction.latitude.toFixed(4)}, {attraction.longitude.toFixed(4)}</dd>
              </div>
            )}
          </dl>
          {!duration && !attraction.best_season && !attraction.opening_hours
            && !attraction.ticket_price && attraction.latitude == null && attraction.longitude == null && (
            <p className="place-visit-empty">Информация о посещении уточняется.</p>
          )}
          <p className="place-visit-note">
            Условия посещения могут меняться. Перед поездкой проверьте актуальную информацию.
          </p>
        </aside>
      </section>

      <section className="community-comment section" aria-labelledby="comment-title">
        <div>
          <span className="section-label">СООБЩЕСТВО ПУТЕШЕСТВЕННИКОВ</span>
          <h2 id="comment-title">Поделитесь впечатлением</h2>
          <p>Расскажите, что стоит знать перед поездкой. Комментарии появляются после проверки.</p>
        </div>
        <form onSubmit={handleCommentSubmit}>
          <label htmlFor="place-comment">Ваш комментарий</label>
          <textarea
            id="place-comment"
            required
            minLength={3}
            maxLength={3000}
            rows={4}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Поделитесь полезным советом или впечатлением…"
          />
          <div className="community-form-footer">
            <div aria-live="polite">
              {commentMessage && <span className="community-success">{commentMessage}</span>}
              {commentError && <span className="community-error">{commentError}. <a href="/login">Войти в кабинет</a></span>}
            </div>
            <button className="button-primary" type="submit" disabled={commentBusy || !comment.trim()}>
              {commentBusy ? 'Отправляем…' : 'Отправить на проверку'}
            </button>
          </div>
        </form>
      </section>

      <section className="place-detail-back">
        <a className="inline-link" href="/#places">
          <ArrowLeft size={17} /> Вернуться к каталогу
        </a>
      </section>
    </main>
  )
}
