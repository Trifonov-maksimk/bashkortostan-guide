import { useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, LogOut, MapPin, MessageCircle, ShieldCheck } from 'lucide-react'
import { fetchMySubmissions, type CommunitySubmission, USER_API } from './tourismApi'

type AccountUser = {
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
  const [logoutBusy, setLogoutBusy] = useState(false)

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

  const logout = async () => {
    setLogoutBusy(true)
    try {
      await fetch(`${USER_API}/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      window.location.assign('/')
    }
  }

  const pendingCount = submissions.filter((item) => item.status === 'pending').length
  const approvedCount = submissions.filter((item) => item.status === 'approved').length

  return (
    <main className="account-page">
      <header className="account-header">
        <a className="logo" href="/"><span className="logo-icon"><MapPin size={23} /></span><span><strong>БАШКОРТОСТАН</strong><small>ЛИЧНЫЙ КАБИНЕТ</small></span></a>
        <a className="community-back" href="/"><ArrowLeft size={16} /> На сайт</a>
      </header>
      <div className="account-content">
        <span className="auth-eyebrow">КАБИНЕТ УЧАСТНИКА</span>
        <h1>Ваши открытия</h1>
        {loading ? <div className="account-state">Загружаем личный кабинет…</div> : loadError || !user ? (
          <section className="account-state account-login-state">
            <h2>Войдите в аккаунт</h2>
            <p>После входа здесь появятся ваши предложения, комментарии и их статус.</p>
            <a className="auth-primary-link" href="/login">Перейти ко входу</a>
          </section>
        ) : (
          <>
            <section className="account-profile-card">
              <div className="account-avatar">{(user.display_name || user.username).slice(0, 1).toUpperCase()}</div>
              <div className="account-profile-main">
                <span className="account-small-label">ПРОФИЛЬ</span>
                <h2>{user.display_name || user.username}</h2>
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
              <div><span className="account-small-label">ВАШ ВКЛАД</span><h2>Комментарии и места</h2></div>
              <a className="account-suggest-link" href="/suggest-place"><MapPin size={15} /> Предложить место</a>
            </div>

            {submissions.length === 0 ? (
              <section className="account-empty"><span><MessageCircle size={19} /></span><h3>Пока здесь пусто</h3><p>Оставьте комментарий на странице места или предложите новую точку на карте.</p><a href="/suggest-place">Предложить первое место</a></section>
            ) : (
              <div className="account-submission-list">
                {submissions.map((item) => (
                  <article className="account-submission" key={item.id}>
                    <div className="account-submission-type">{item.kind === 'comment' ? <MessageCircle size={15} /> : <MapPin size={15} />}{item.kind === 'comment' ? 'Комментарий' : 'Предложенное место'}</div>
                    <h3>{item.name || item.attraction?.name || 'Комментарий к месту'}</h3>
                    <p>{item.content}</p>
                    <div className="account-submission-bottom">
                      <time>{new Date(item.created_at).toLocaleDateString('ru-RU')}</time>
                      <span className={`submission-status status-${item.status}`}>
                        {item.status === 'approved' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}
                        {statusLabel(item.status)}
                      </span>
                    </div>
                    {item.attraction && <a className="account-place-link" href={`/places/${encodeURIComponent(item.attraction.slug)}`}>Открыть место</a>}
                  </article>
                ))}
              </div>
            )}

            {user.is_admin && <a className="account-admin-link" href="/admin"><ShieldCheck size={16} /> Перейти в панель администратора</a>}
          </>
        )}
      </div>
    </main>
  )
}

export { AccountPage }
