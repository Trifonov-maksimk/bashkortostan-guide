import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Clock3,
  Compass,
  MapPin,
  Mountain,
  Star,
  Ticket,
} from 'lucide-react'
import {
  fetchAttractionBySlug,
  fetchAttractionReviews,
  fetchMyAttractionReview,
  getAttractionImage,
  submitComment,
  updateMyReview,
  type Attraction,
  type AttractionReviewSummary,
  type CommunitySubmission,
} from './tourismApi'

function formatDuration(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours && rest) return hours + ' ч ' + rest + ' мин'
  if (hours) return hours + ' ч'
  return rest + ' мин'
}

export function AttractionPage({ slug }: { slug: string }) {
  const [attraction, setAttraction] = useState<Attraction | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'not-found' | 'request-failed' | null>(null)
  const [comment, setComment] = useState('')
  const [rating, setRating] = useState(5)
  const [reviewSummary, setReviewSummary] = useState<AttractionReviewSummary | null>(null)
  const [reviewsLoading, setReviewsLoading] = useState(true)
  const [myReview, setMyReview] = useState<CommunitySubmission | null>(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentMessage, setCommentMessage] = useState('')
  const [commentError, setCommentError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    fetchAttractionBySlug(slug, controller.signal)
      .then((item) => {
        setAttraction(item)
        setReviewSummary(null)
        setReviewsLoading(true)
        setMyReview(null)
        setComment('')
        setRating(5)
      })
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
    if (!attraction) return
    const description = attraction.short_description.trim().slice(0, 180)
    const previousTitle = document.title
    const descriptionTag = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    const openGraphTitleTag = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')
    const openGraphDescriptionTag = document.querySelector<HTMLMetaElement>('meta[property="og:description"]')
    const previousDescription = descriptionTag?.content
    const previousOpenGraphTitle = openGraphTitleTag?.content
    const previousOpenGraphDescription = openGraphDescriptionTag?.content
    document.title = `${attraction.name} — ${attraction.region.name} | БашГид`
    if (descriptionTag) descriptionTag.content = description
    if (openGraphTitleTag) openGraphTitleTag.content = `${attraction.name} — БашГид`
    if (openGraphDescriptionTag) openGraphDescriptionTag.content = description
    return () => {
      document.title = previousTitle
      if (descriptionTag && previousDescription != null) descriptionTag.content = previousDescription
      if (openGraphTitleTag && previousOpenGraphTitle != null) openGraphTitleTag.content = previousOpenGraphTitle
      if (openGraphDescriptionTag && previousOpenGraphDescription != null) openGraphDescriptionTag.content = previousOpenGraphDescription
    }
  }, [attraction])

  const attractionId = attraction?.id

  useEffect(() => {
    if (attractionId == null) return
    let active = true
    const controller = new AbortController()
    fetchAttractionReviews(attractionId, controller.signal)
      .then((summary) => { if (active) setReviewSummary(summary) })
      .catch(() => { if (active) setReviewSummary(null) })
      .finally(() => { if (active) setReviewsLoading(false) })
    fetchMyAttractionReview(attractionId)
      .then((review) => {
        if (!active || !review) return
        setMyReview(review)
        setComment(review.content)
        setRating(review.rating ?? 5)
      })
      .catch(() => { if (active) setMyReview(null) })
    return () => {
      active = false
      controller.abort()
    }
  }, [attractionId])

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
  const duration = formatDuration(attraction.duration_minutes)
  const description = attraction.description || attraction.short_description

  const handleCommentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCommentBusy(true)
    setCommentMessage('')
    setCommentError('')
    try {
      const savedReview = myReview
        ? await updateMyReview(myReview.id, comment.trim(), rating)
        : await submitComment(attraction.id, comment.trim(), rating)
      setMyReview(savedReview)
      if (!myReview) setComment('')
      setRating(savedReview.rating ?? 5)
      setCommentMessage(myReview ? 'Изменения отправлены на повторную проверку.' : 'Спасибо! Отзыв отправлен на проверку.')
      const updatedSummary = await fetchAttractionReviews(attraction.id).catch(() => null)
      if (updatedSummary) setReviewSummary(updatedSummary)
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
          <div className="place-rating-summary" aria-label={reviewSummary?.average_rating == null ? 'Оценок пока нет' : `Средняя оценка ${reviewSummary.average_rating} из 5`}>
            <Star size={17} fill="currentColor" />
            <strong>{reviewSummary?.average_rating?.toFixed(1) ?? '—'}</strong>
            <span>{reviewSummary?.rating_count ?? 0} оценок</span>
          </div>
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
          {attraction.latitude != null && attraction.longitude != null && (
            <a className="inline-link" href={`/?lat=${attraction.latitude}&lon=${attraction.longitude}#district-map`}>
              Открыть на карте БашГида <ArrowUpRight size={16} />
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
            {attraction.phone && (
              <div><dt>Телефон</dt><dd><a href={`tel:${attraction.phone.replace(/[^+\d]/g, '')}`}>{attraction.phone}</a></dd></div>
            )}
            {attraction.website_url && (
              <div><dt>Сайт</dt><dd><a href={attraction.website_url} target="_blank" rel="noreferrer">Официальный сайт</a></dd></div>
            )}
            {attraction.social_links?.length ? (
              <div><dt>Социальные сети</dt><dd className="place-social-links">{attraction.social_links.map((link) => <a href={link} key={link} target="_blank" rel="noreferrer">Открыть ссылку</a>)}</dd></div>
            ) : null}
            {attraction.public_transport && (
              <div><dt>Общественный транспорт</dt><dd>{attraction.public_transport}</dd></div>
            )}
            {attraction.parking_info && (
              <div><dt>Парковка</dt><dd>{attraction.parking_info}</dd></div>
            )}
            {attraction.access_info && (
              <div><dt>Как добраться</dt><dd>{attraction.access_info}</dd></div>
            )}
            {attraction.latitude != null && attraction.longitude != null && (
              <div>
                <dt><MapPin size={16} /> Координаты</dt>
                <dd>{attraction.latitude.toFixed(4)}, {attraction.longitude.toFixed(4)}</dd>
              </div>
            )}
          </dl>
          {!duration && !attraction.best_season && !attraction.opening_hours
            && !attraction.ticket_price && !attraction.phone && !attraction.website_url
            && !attraction.social_links?.length && !attraction.public_transport
            && !attraction.parking_info && !attraction.access_info
            && attraction.latitude == null && attraction.longitude == null && (
            <p className="place-visit-empty">Информация о посещении уточняется.</p>
          )}
          <p className="place-visit-note">
            Условия посещения могут меняться. Перед поездкой проверьте актуальную информацию.
          </p>
        </aside>
      </section>

      <section className="place-reviews section" aria-labelledby="reviews-title">
        <div className="place-reviews-heading">
          <div><span className="section-label">ОТЗЫВЫ ПОСЕТИТЕЛЕЙ</span><h2 id="reviews-title">Впечатления путешественников</h2></div>
          <div className="place-reviews-score"><Star size={18} fill="currentColor" /><strong>{reviewSummary?.average_rating?.toFixed(1) ?? '—'}</strong><span>{reviewSummary?.rating_count ?? 0} оценок</span></div>
        </div>
        {reviewsLoading ? <p className="place-reviews-empty">Загружаем отзывы…</p> : !reviewSummary ? <p className="place-reviews-empty">Отзывы временно недоступны.</p> : reviewSummary.reviews.length === 0 ? (
          <p className="place-reviews-empty">Пока нет опубликованных отзывов. Ваш отзыв поможет другим путешественникам.</p>
        ) : (
          <div className="place-review-list">
            {reviewSummary.reviews.map((review) => (
              <article className="place-review-card" key={review.id}>
                <div className="place-review-card-meta">
                  <strong>Путешественник</strong>
                  <time>{new Date(review.created_at).toLocaleDateString('ru-RU')}</time>
                </div>
                {review.rating != null && <div className="place-review-stars" aria-label={`Оценка ${review.rating} из 5`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} size={14} fill={index < (review.rating ?? 0) ? 'currentColor' : 'none'} />)}</div>}
                <p>{review.content}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="community-comment section" aria-labelledby="comment-title">
        <div>
          <span className="section-label">СООБЩЕСТВО ПУТЕШЕСТВЕННИКОВ</span>
          <h2 id="comment-title">Оцените поездку</h2>
          <p>Поставьте оценку и расскажите, что стоит знать перед поездкой. Отзыв появится после проверки.</p>
          {myReview && <p className="community-review-status">Ваш отзыв: {myReview.status === 'approved' ? 'опубликован' : myReview.status === 'rejected' ? 'не опубликован' : 'на проверке'}. Изменение отправит его на повторную проверку.</p>}
        </div>
        <form onSubmit={handleCommentSubmit}>
          <fieldset className="community-rating-picker">
            <legend>Ваша оценка</legend>
            {Array.from({ length: 5 }, (_, index) => {
              const value = index + 1
              return <button type="button" key={value} aria-label={`${value} из 5`} aria-pressed={rating === value} onClick={() => setRating(value)}><Star size={25} fill={value <= rating ? 'currentColor' : 'none'} /></button>
            })}
            <span>{rating} из 5</span>
          </fieldset>
          <label htmlFor="place-comment">Ваш отзыв</label>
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
              {commentError && <span className="community-error">{commentError}{commentError.toLocaleLowerCase('ru-RU').includes('авторизац') && <>. <a href="/login">Войти в кабинет</a></>}</span>}
            </div>
            <button className="button-primary" type="submit" disabled={commentBusy || !comment.trim()}>
              {commentBusy ? 'Сохраняем…' : myReview ? 'Сохранить изменения' : 'Отправить отзыв'}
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
