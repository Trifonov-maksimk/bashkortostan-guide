import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { ReviewPhotoPicker, ReviewPhotos } from './PhotoEditor'
import { PlaceActions } from './TravelActions'
import { VideoLibrary } from './VideoLibrary'
import { FeedbackButton } from './FeedbackButton'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  MapPin,
  Mountain,
  Star,
  Ticket,
} from 'lucide-react'
import {
  deleteMyReview,
  fetchAttractions,
  fetchAttractionBySlug,
  fetchAttractionReviews,
  fetchMyAttractionReview,
  getAttractionImage,
  resolvePhotoUrl,
  saveReview,
  type Attraction,
  type AttractionReviewSummary,
  type CommunitySubmission,
} from './tourismApi'
import { ThemeToggle } from './ThemeToggle'
import { PlaceNavigation } from './NavigationActions'
import { EventPreview } from './EventFeed'
import { FacilityPicker } from './FacilityPicker'
import { VisitorDetails } from './VisitorInfo'
import { DownloadButton } from './DownloadButton'
import { destination } from './planning'
import type { Mode, Point } from './trips'

const MiniMap = lazy(() => import('./CoordinatePickerMap').then(m => ({ default: m.CoordinatePickerMap })))

function PlaceMap({ place }: { place: Attraction }) {
  const [selected, setSelected] = useState<Mode | 'place'>('place')
  const points: (Point & { label: string; id: Mode | 'place' })[] = []
  if (place.latitude != null && place.longitude != null) {
    points.push({ id: 'place', label: 'Место', latitude: place.latitude, longitude: place.longitude })
  }
  for (const mode of ['auto', 'pedestrian'] as const) {
    const { access, point } = destination(place, mode)
    if (access && point) points.push({ id: mode, label: access, ...point })
  }
  const current = points.find(item => item.id === selected) ?? points[0]
  if (!current) return null
  const { latitude, longitude } = current
  return <>
    {points.length > 1 && <div className="nav-tools nav-place">
      <div className="nav-row" role="group" aria-label="Показать на карте">
        {points.map(item => <button type="button" key={item.id} aria-pressed={item === current}
          onClick={() => setSelected(item.id)}>{item.label}</button>)}
      </div>
    </div>}
    <p>{current.label} · {latitude}, {longitude} · <a className="inline-link" target="_blank" rel="noreferrer"
      href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`}>OpenStreetMap ↗</a>
      {current.id === 'place' && place.coordinate_source && <> · <a className="inline-link" href={place.coordinate_source}
        target="_blank" rel="noreferrer">Сверить координаты ↗</a></>}
    </p>
    <Suspense fallback={<p>Загружаем карту…</p>}><MiniMap value={current} /></Suspense>
    <PlaceNavigation place={place} mode={selected === 'place' ? (current.id === 'pedestrian' ? 'pedestrian' : 'auto') : selected}
      setMode={setSelected} />
  </>
}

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
  const [similar, setSimilar] = useState<Attraction[]>([])
  const [selectedImage, setSelectedImage] = useState('')
  const touchStart = useRef<{ x: number, y: number } | null>(null)
  const [photos, setPhotos] = useState<(File | string)[]>([])
  const [moreBusy, setMoreBusy] = useState(false)
  const [moreError, setMoreError] = useState(false)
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
        fetchAttractions({ categoryId: item.category_id, limit: 4, signal: controller.signal })
          .then(places => setSimilar(places.filter(p => p.id !== item.id).slice(0, 3)))
          .catch(() => setSimilar([]))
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
        setPhotos(review.photos ?? [])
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

  const gallery = [...new Set([getAttractionImage(attraction), ...(attraction.photos ?? []).map(resolvePhotoUrl)].filter((url): url is string => Boolean(url)))]
  const index = Math.max(0, gallery.indexOf(selectedImage))
  const image = gallery[index]
  const credit = image === attraction.photo_credit?.url
    ? attraction.photo_credit
    : attraction.gallery_credits?.find(photo => photo.url === image)
  const move = (step: number) => {
    if (gallery.length > 1) setSelectedImage(gallery[(index + step + gallery.length) % gallery.length])
  }
  const loadReviews = async () => {
    if (!reviewSummary) return
    setMoreBusy(true)
    setMoreError(false)
    try {
      const page = await fetchAttractionReviews(attraction.id, undefined, reviewSummary.reviews.length)
      setReviewSummary({ ...page, reviews: [...reviewSummary.reviews, ...page.reviews] })
    } catch { setMoreError(true) }
    finally { setMoreBusy(false) }
  }
  const duration = formatDuration(attraction.duration_minutes)
  const description = attraction.description || attraction.short_description

  const removeReview = async () => {
    if (!myReview || !window.confirm('Удалить ваш отзыв и оценку?')) return
    setCommentBusy(true)
    setCommentError('')
    setCommentMessage('')
    try {
      await deleteMyReview(myReview.id)
      setMyReview(null)
      setPhotos([])
      setComment('')
      setRating(5)
      setCommentMessage('Отзыв удалён.')
      setReviewSummary(await fetchAttractionReviews(attraction.id).catch(() => null))
    } catch {
      setCommentError('Не удалось удалить отзыв. Проверьте авторизацию.')
    } finally { setCommentBusy(false) }
  }

  const handleCommentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setCommentBusy(true)
    setCommentMessage('')
    setCommentError('')
    try {
      const savedReview = await saveReview(attraction.id, myReview, comment.trim(), rating, photos)
      setMyReview(savedReview)
      setPhotos(savedReview.photos ?? [])
      setComment(savedReview.content)
      setRating(savedReview.rating ?? 5)
      setCommentMessage(myReview ? 'Изменения отправлены на повторную проверку.' : 'Спасибо! Отзыв отправлен на проверку.')
      const updatedSummary = await fetchAttractionReviews(attraction.id).catch(() => null)
      setReviewSummary(updatedSummary)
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
        <div className="header-tools">
          <nav className="place-page-nav" aria-label="Основная навигация">
            <a href="/#places">Места</a>
            <a href="/#district-map">Карта районов</a>
            <a href="/account">Личный кабинет</a>
          </nav>
          <ThemeToggle />
        </div>
      </header>

      <nav className="place-breadcrumbs" aria-label="Навигационная цепочка">
        <a href="/#places">Все места</a>
        <span aria-hidden="true">/</span>
        <span>{attraction.name}</span>
      </nav>

      <section className="place-detail-hero" onKeyDown={event => {
        if (gallery.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault()
          move(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}>
        <div className="place-detail-image" role="group" aria-label="Фотографии места"
          onTouchStart={({ touches }) => {
            touchStart.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null
          }}
          onTouchEnd={({ changedTouches }) => {
            if (!touchStart.current) return
            const dx = changedTouches[0].clientX - touchStart.current.x
            const dy = changedTouches[0].clientY - touchStart.current.y
            touchStart.current = null
            if (Math.abs(dx) > Math.max(45, Math.abs(dy))) move(dx < 0 ? 1 : -1)
          }}>
          {image
            ? <img src={image} referrerPolicy="no-referrer" alt={credit?.caption || attraction.name} fetchPriority="high" />
            : <div className="place-detail-image-placeholder">
                <Mountain size={54} />
                <span>Фотография скоро появится</span>
              </div>}
          {gallery.length > 1 && <>
            <button className="gallery-arrow prev" aria-label="Предыдущее фото" onClick={() => move(-1)}><ChevronLeft /></button>
            <button className="gallery-arrow next" aria-label="Следующее фото" onClick={() => move(1)}><ChevronRight /></button>
            <span className="gallery-count" aria-live="polite">{index + 1} / {gallery.length}</span>
          </>}
          <span className="place-detail-image-caption">
            <MapPin size={15} /> {attraction.region.name}
          </span>
        </div>
        <div className="place-detail-heading">
          <span className="section-label">{attraction.category.name}</span>
          <h1>{attraction.name}</h1>
          <p>{attraction.short_description}</p>
          {credit && (
            <small className="source-line">{credit.caption || 'Фото'} · <a href={credit.source} target="_blank" rel="noreferrer">
              {credit.author}</a> · <a href={credit.license_url} target="_blank" rel="noreferrer">
              {credit.license}</a> · Wikimedia Commons
            </small>
          )}
          {gallery.length > 1 && <div className="place-gallery">{gallery.map((url, i) =>
            <button key={url} aria-pressed={image === url} onClick={() => setSelectedImage(url)}><img src={url} referrerPolicy="no-referrer" alt={`Фото ${i + 1}`} /></button>
          )}</div>}
          <div className="place-rating-summary" aria-label={reviewSummary?.average_rating == null ? 'Оценок пока нет' : `Средняя оценка ${reviewSummary.average_rating} из 5`}>
            <Star size={17} fill="currentColor" />
            <strong>{reviewSummary?.average_rating?.toFixed(1) ?? '—'}</strong>
            <span>{reviewSummary?.rating_count ?? 0} оценок</span>
          </div>
          <PlaceActions place={attraction} />
          <DownloadButton place={attraction} />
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
          <a className="inline-link" href={`/regions/${attraction.region_id}`}>{attraction.region.name} ↗</a>
          {!!attraction.facts?.length && <><h3>Интересные факты</h3><ul>{attraction.facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul></>}
          {attraction.coordinate_note && <p>{attraction.coordinate_note}
            {attraction.location_source && <> <a className="inline-link" href={attraction.location_source} target="_blank" rel="noreferrer">Об источнике ↗</a></>}
          </p>}
          <PlaceMap key={attraction.id} place={attraction} />
          {attraction.latitude != null && attraction.longitude != null &&
            <FacilityPicker origin={{ latitude: attraction.latitude, longitude: attraction.longitude }} />}
          <EventPreview key={attraction.id} placeIds={[attraction.id]} />
          <p><a className="inline-link" href={'/journeys?place=' + attraction.id}>Добавить в путешествие ↗</a></p>
          <FeedbackButton key={attraction.id} kind="correction" place={attraction}/>
          {attraction.address && (
            <p className="place-detail-address"><MapPin size={17} />{attraction.address}</p>
          )}
          {attraction.latitude != null && attraction.longitude != null && (
            <a className="inline-link" href={`/?lat=${attraction.latitude}&lon=${attraction.longitude}#district-map`}>
              Открыть на карте БашГида <ArrowUpRight size={16} />
            </a>
          )}
          {(destination(attraction, 'auto').point || destination(attraction, 'pedestrian').point) && (
            <div className="route-entry"><a className="button-primary" href={`/routes/new?place=${attraction.id}`}>
              Создать маршрут отсюда <ArrowUpRight size={16} />
            </a></div>
          )}
        </div>

        <aside className="place-visit-card" aria-label="Информация для посещения">
          <span className="section-label">ПЛАНИРУЙТЕ ПОЕЗДКУ</span>
          <h2>Перед визитом</h2>
          <dl>
            {attraction.visit_info && <VisitorDetails info={attraction.visit_info} />}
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
              <div><dt>Сайт</dt><dd><a href={attraction.website_url} target="_blank" rel="noreferrer">Открыть сайт</a></dd></div>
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
          {!duration && !attraction.best_season && !attraction.opening_hours && !attraction.visit_info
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

      {similar.length > 0 && <section className="section similar-places"><h2>Похожие места</h2>
        {similar.map(item => <a className="region-map-attraction" key={item.id} href={`/places/${encodeURIComponent(item.slug)}`}>{item.name}<ArrowUpRight size={16} /></a>)}
      </section>}
      <VideoLibrary key={attraction.id} mode="place" placeId={attraction.id} />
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
                <ReviewPhotos photos={review.photos} />
                <FeedbackButton kind="review" target={review.id}/>
              </article>
            ))}
          </div>
        )}
        {moreError && <p role="alert">Не удалось загрузить отзывы. Попробуйте ещё раз.</p>}
        {reviewSummary && reviewSummary.total > reviewSummary.reviews.length &&
          <button className="button-primary" disabled={moreBusy || commentBusy} onClick={loadReviews}>Ещё отзывы</button>}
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
          <ReviewPhotoPicker photos={photos} change={setPhotos} busy={commentBusy} />
          <div className="community-form-footer">
            <div aria-live="polite">
              {commentMessage && <span className="community-success">{commentMessage}</span>}
              {commentError && <span className="community-error">{commentError}{commentError.toLocaleLowerCase('ru-RU').match(/авторизац|войти/) && <>. <a href="/login">Войти в кабинет</a></>}</span>}
            </div>
            {myReview && <button type="button" className="category" disabled={commentBusy || moreBusy} onClick={removeReview}>Удалить отзыв</button>}
            <button className="button-primary" type="submit" disabled={commentBusy || moreBusy || !comment.trim()}>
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
