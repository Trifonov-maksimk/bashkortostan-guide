import { ReviewPhotos } from './PhotoEditor'
import { NoticeBell } from './FeedbackButton'
import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, LogOut, MapPin, MessageCircle, ShieldCheck, Star, Trash2 } from 'lucide-react'
import { deleteMyReview, fetchMySubmissions, type CommunitySubmission, USER_API } from './tourismApi'
import { ThemeToggle } from './ThemeToggle'
import { applications, type NavigatorId } from './navigation'

const TravelBoard = lazy(() => import('./TravelBoard'))

type AccountUser = {
  preferred_navigator: NavigatorId | null
  id: number
  username: string
  email: string | null
  display_name: string | null
  email_verified: boolean
  is_admin: boolean
  created_at: string
}

function statusLabel(status: CommunitySubmission['status']) {
  if (status === 'approved') return 'Одобрено'
  if (status === 'rejected') return 'Не опубликовано'
  return 'На проверке'
}

function AccountPage() {
  const [user, setUser] = useState<AccountUser | null>(null)
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [profileStatus, setProfileStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)
  const [deletingReviewId, setDeletingReviewId] = useState<number | null>(null)
  const [reviewActionError, setReviewActionError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      fetch(`${USER_API}/users/me`, { credentials: 'include' }).then(async (response) => {
        if (!response.ok) throw new Error('profile')
        return response.json() as Promise<AccountUser>
      }),
      fetchMySubmissions(),
    ])
      .then(([profile, mySubmissions]) => {
        if (active) {
          setUser(profile)
          setSubmissions(mySubmissions)
        }
      })
      .catch(() => { if (active) setLoadError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const saveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setSaving(true)
    try {
      const response = await fetch(USER_API + '/users/me', {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: fields.get('display_name'),
          preferred_navigator: fields.get('preferred_navigator') || null,
        }),
      })
      if (!response.ok) throw new Error()
      setUser(await response.json())
      setProfileStatus('Профиль сохранён')
    } catch {
      setProfileStatus('Не удалось сохранить профиль. Проверьте ввод и авторизацию.')
    } finally { setSaving(false) }
  }

  const logout = async () => {
    setLogoutBusy(true)
    try {
      const response = await fetch(USER_API + '/auth/logout', { method: 'POST', credentials: 'include' })
      if (!response.ok) throw new Error()
      window.location.assign('/')
    } catch {
      setLogoutBusy(false)
      setProfileStatus('Выход не выполнен. Попробуйте снова.')
    }
  }

  const deleteReview = async (review: CommunitySubmission) => {
    if (!window.confirm('Удалить ваш отзыв или комментарий? Это действие нельзя отменить.')) return
    setDeletingReviewId(review.id)
    setReviewActionError('')
    try {
      await deleteMyReview(review.id)
      setSubmissions((current) => current.filter((item) => item.id !== review.id))
    } catch (reason) {
      setReviewActionError(reason instanceof Error ? reason.message : 'Не удалось удалить отзыв.')
    } finally {
      setDeletingReviewId(null)
    }
  }

  const pendingCount = submissions.filter((item) => item.status === 'pending').length
  const approvedCount = submissions.filter((item) => item.status === 'approved').length

  return (
    <main className="account-page">
      <header className="account-header">
        <a className="logo" href="/"><span className="logo-icon"><MapPin size={23} /></span><span><strong>БАШКОРТОСТАН</strong><small>ЛИЧНЫЙ КАБИНЕТ</small></span></a>
        <div className="header-tools">{user && <NoticeBell />}<ThemeToggle /><a className="community-back" href="/"><ArrowLeft size={16} /> На сайт</a></div>
      </header>
      <div className="account-content">
        <span className="auth-eyebrow">КАБИНЕТ УЧАСТНИКА</span>
        <h1>Мой Башкортостан</h1>
        {loading ? <div className="account-state">Загружаем личный кабинет…</div> : loadError || !user ? (
          <section className="account-state account-login-state">
            <h2>Войдите в аккаунт</h2>
            <p>После входа здесь появятся ваши предложения, комментарии и их статус.</p>
            <a className="auth-primary-link" href="/login">Перейти ко входу</a>
          </section>
        ) : (
          <Suspense fallback={<p>Открываем кабинет…</p>}><TravelBoard name={user.display_name || user.username}>
            <section className="account-profile-card">
              <div className="account-avatar">{(user.display_name || user.username).slice(0, 1).toUpperCase()}</div>
              <div className="account-profile-main">
                <span className="account-small-label">ПРОФИЛЬ</span>
                <h2>{user.display_name || user.username}</h2>
                <form onSubmit={saveProfile} className="profile-edit">
                  <label>Отображаемое имя
                    <input key={user.display_name} name="display_name" required maxLength={150} defaultValue={user.display_name || user.username} />
                  </label>
                  <label>Навигатор по умолчанию
                    <select name="preferred_navigator" defaultValue={user.preferred_navigator ?? ''}>
                      <option value="">Выбирать каждый раз</option>
                      {Object.entries(applications).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </label>
                  <button disabled={saving}>Сохранить профиль</button>
                  <span role="status">{profileStatus}</span>
                </form>
                <p>{user.email || 'Аккаунт VK ID'}</p>
              </div>
              <div className={user.email_verified ? 'account-verification verified' : 'account-verification'}>
                {user.email_verified ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}
                {user.email_verified ? 'Email подтверждён' : 'Email не подтверждён'}
              </div>
              <button className="account-logout" onClick={logout} disabled={logoutBusy}><LogOut size={16} />{logoutBusy ? 'Выходим…' : 'Выйти'}</button>
            </section>

            <section className="account-stats" aria-label="Ваш вклад в путеводитель">
              <article><strong>{submissions.length}</strong><span>всего предложений</span></article>
              <article><strong>{pendingCount}</strong><span>на проверке</span></article>
              <article><strong>{approvedCount}</strong><span>одобрено</span></article>
            </section>

            <div className="account-section-heading">
              <a className="account-suggest-link" href="/routes/mine"><MapPin size={15} /> Мои маршруты</a>
              <a className="account-suggest-link" href="/journeys">Мои путешествия</a>
              <a className="account-suggest-link" href="/routes/new">Создать маршрут</a>
            </div>
            <div className="account-section-heading">
              <div><span className="account-small-label">ВАШ ВКЛАД</span><h2>Комментарии и места</h2></div>
              <a className="account-suggest-link" href="/suggest-place"><MapPin size={15} /> Предложить место</a>
            </div>
            {reviewActionError && <p className="account-review-error" role="alert">{reviewActionError}</p>}

            {submissions.length === 0 ? (
              <section className="account-empty"><span><MessageCircle size={19} /></span><h3>Пока здесь пусто</h3><p>Оставьте комментарий на странице места или предложите новую точку на карте.</p><a href="/suggest-place">Предложить первое место</a></section>
            ) : (
              <div className="account-submission-list">
                {submissions.map((item) => (
                  <article className="account-submission" key={item.id}>
                    <div className="account-submission-type">{item.kind === 'comment' ? <MessageCircle size={15} /> : <MapPin size={15} />}{item.kind === 'comment' ? 'Комментарий' : 'Предложенное место'}</div>
                    <h3>{item.name || item.attraction?.name || 'Комментарий к месту'}</h3>
                    {item.rating != null && <div className="account-review-rating"><Star size={14} fill="currentColor" /> Ваша оценка: {item.rating} из 5</div>}
                    <p>{item.content}</p>
                    {item.kind === 'comment' && <ReviewPhotos photos={item.photos} />}
                    <div className="account-submission-bottom">
                      <time>{new Date(item.created_at).toLocaleDateString('ru-RU')}</time>
                      <span className={`submission-status status-${item.status}`}>
                        {item.status === 'approved' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                        {statusLabel(item.status)}
                      </span>
                    </div>
                    {item.attraction && <div className="account-review-actions">
                      <a className="account-place-link" href={`/places/${encodeURIComponent(item.attraction.slug)}`}>{item.kind === 'comment' ? item.rating != null ? 'Изменить отзыв' : 'Изменить комментарий' : 'Открыть место'}</a>
                      {item.kind === 'comment' && <button type="button" disabled={deletingReviewId === item.id} onClick={() => deleteReview(item)}><Trash2 size={14} />{deletingReviewId === item.id ? 'Удаляем…' : 'Удалить'}</button>}
                    </div>}
                  </article>
                ))}
              </div>
            )}

            {user.is_admin && <a className="account-admin-link" href="/admin"><ShieldCheck size={16} /> Перейти в панель администратора</a>}
          </TravelBoard></Suspense>
        )}
      </div>
    </main>
  )
}

export { AccountPage }
