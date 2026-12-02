import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, KeyRound, MapPin, Plus, Search, ShieldCheck, Users, X } from 'lucide-react'
import {
  changePassword,
  createAdminAttraction,
  fetchAdminUser,
  fetchAdminUserComments,
  fetchAdminUsers,
  fetchAdminSubmissions,
  fetchCategories,
  fetchRegions,
  moderateSubmission,
  updateAdminRole,
  type AdminManagedUser,
  type Category,
  type CommunitySubmission,
  type Region,
  USER_API,
} from './tourismApi'

const CoordinatePickerMap = lazy(() => import('./CoordinatePickerMap').then((module) => ({ default: module.CoordinatePickerMap })))

type AdminUser = {
  id: number
  username: string
  display_name?: string | null
  is_admin: boolean
}

type AdminTab = 'create' | 'comments' | 'places' | 'users' | 'security'

const emptyForm = {
  name: '',
  slug: '',
  short_description: '',
  description: '',
  category_id: '',
  region_id: '',
  address: '',
  latitude: '',
  longitude: '',
  image_url: '',
  opening_hours: '',
  ticket_price: '',
  duration_minutes: '',
  best_season: '',
}

function AdminPage() {
  const [user, setUser] = useState<AdminUser | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [profileError, setProfileError] = useState(false)
  const [tab, setTab] = useState<AdminTab>('create')
  const [categories, setCategories] = useState<Category[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [submissions, setSubmissions] = useState<CommunitySubmission[]>([])
  const [queueLoading, setQueueLoading] = useState(false)
  const [queueError, setQueueError] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [formBusy, setFormBusy] = useState(false)
  const [formMessage, setFormMessage] = useState('')
  const [formError, setFormError] = useState('')
  const [moderatingId, setModeratingId] = useState<number | null>(null)
  const [setupAvailable, setSetupAvailable] = useState(false)
  const [managedUsers, setManagedUsers] = useState<AdminManagedUser[]>([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [userSearch, setUserSearch] = useState('')
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null)
  const [selectedProfile, setSelectedProfile] = useState<AdminManagedUser | null>(null)
  const [selectedComments, setSelectedComments] = useState<CommunitySubmission[]>([])
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileErrorMessage, setProfileErrorMessage] = useState('')
  const [roleBusyId, setRoleBusyId] = useState<number | null>(null)
  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' })
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [rejectingId, setRejectingId] = useState<number | null>(null)
  const [rejectionNote, setRejectionNote] = useState('')

  useEffect(() => {
    let active = true
    fetch(`${USER_API}/users/me`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) throw new Error('profile')
        return response.json() as Promise<AdminUser>
      })
      .then((profile) => {
        if (active) setUser(profile)
      })
      .catch(() => {
        if (active) setProfileError(true)
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!profileError) return
    fetch(`${USER_API}/auth/admin-setup-status`)
      .then((response) => response.json() as Promise<{ available?: boolean }>)
      .then((result) => setSetupAvailable(Boolean(result.available)))
      .catch(() => setSetupAvailable(false))
  }, [profileError])

  useEffect(() => {
    if (!user?.is_admin) return
    fetchCategories().then(setCategories).catch(() => setCategories([]))
    fetchRegions().then(setRegions).catch(() => setRegions([]))
  }, [user])

  useEffect(() => {
    if (!user?.is_admin || tab === 'create') return
    if (tab === 'users') {
      fetchAdminUsers()
        .then(setManagedUsers)
        .catch((error: unknown) => setQueueError(error instanceof Error ? error.message : 'Не удалось загрузить пользователей.'))
        .finally(() => setUsersLoading(false))
      return
    }
    if (tab === 'security') return
    let active = true
    fetchAdminSubmissions(tab === 'comments' ? 'comment' : 'place_suggestion')
      .then((items) => { if (active) setSubmissions(items) })
      .catch(() => { if (active) setQueueError('Не удалось загрузить очередь. Попробуйте обновить страницу.') })
      .finally(() => { if (active) setQueueLoading(false) })
    return () => { active = false }
  }, [user, tab])

  useEffect(() => {
    if (!selectedUserId || tab !== 'users') return
    let active = true
    Promise.all([fetchAdminUser(selectedUserId), fetchAdminUserComments(selectedUserId)])
      .then(([profile, comments]) => {
        if (!active) return
        setSelectedProfile(profile)
        setSelectedComments(comments)
      })
      .catch((error: unknown) => {
        if (active) setProfileErrorMessage(error instanceof Error ? error.message : 'Не удалось загрузить профиль.')
      })
      .finally(() => { if (active) setProfileLoading(false) })
    return () => { active = false }
  }, [selectedUserId, tab])

  const updateForm = (field: keyof typeof emptyForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }))
    setFormMessage('')
    setFormError('')
  }

  const openQueue = (nextTab: 'comments' | 'places') => {
    if (tab === nextTab) return
    setQueueLoading(true)
    setQueueError('')
    setTab(nextTab)
  }

  const submitAttraction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormBusy(true)
    setFormError('')
    setFormMessage('')
    try {
      const numeric = (value: string) => value.trim() ? Number(value) : null
      const created = await createAdminAttraction({
        name: form.name.trim(),
        slug: form.slug.trim() || null,
        short_description: form.short_description.trim(),
        description: form.description.trim() || null,
        category_id: Number(form.category_id),
        region_id: Number(form.region_id),
        address: form.address.trim() || null,
        latitude: numeric(form.latitude),
        longitude: numeric(form.longitude),
        image_url: form.image_url.trim() || null,
        opening_hours: form.opening_hours.trim() || null,
        ticket_price: form.ticket_price.trim() || null,
        duration_minutes: numeric(form.duration_minutes),
        best_season: form.best_season.trim() || null,
      })
      setForm(emptyForm)
      setFormMessage(`«${created.name}» добавлено в каталог.`)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось добавить место.')
    } finally {
      setFormBusy(false)
    }
  }

  const moderate = async (submission: CommunitySubmission, action: 'approved' | 'rejected') => {
    setModeratingId(submission.id)
    setQueueError('')
    try {
      await moderateSubmission(submission.id, action, action === 'rejected' ? rejectionNote : undefined)
      setSubmissions((current) => current.filter((item) => item.id !== submission.id))
      setRejectingId(null)
      setRejectionNote('')
    } catch (error) {
      setQueueError(error instanceof Error ? error.message : 'Не удалось обработать запись.')
    } finally {
      setModeratingId(null)
    }
  }

  const changeAdminRole = async (target: AdminManagedUser) => {
    setRoleBusyId(target.id)
    setQueueError('')
    try {
      const updated = await updateAdminRole(target.id, !target.is_admin)
      setManagedUsers((current) => current.map((item) => item.id === updated.id ? updated : item))
      setSelectedProfile((current) => current?.id === updated.id ? updated : current)
    } catch (error) {
      setQueueError(error instanceof Error ? error.message : 'Не удалось изменить роль.')
    } finally {
      setRoleBusyId(null)
    }
  }

  const openUserProfile = (member: AdminManagedUser) => {
    if (selectedUserId === member.id) {
      setSelectedUserId(null)
      setSelectedProfile(null)
      setSelectedComments([])
      return
    }
    setSelectedUserId(member.id)
    setSelectedProfile(null)
    setSelectedComments([])
    setProfileErrorMessage('')
    setProfileLoading(true)
  }

  const submitPasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordMessage('')
    if (passwordForm.next !== passwordForm.confirm) {
      setPasswordError('Новый пароль и подтверждение не совпадают.')
      return
    }
    setPasswordBusy(true)
    try {
      const result = await changePassword({ current_password: passwordForm.current, new_password: passwordForm.next })
      setPasswordMessage(result.message)
      setPasswordForm({ current: '', next: '', confirm: '' })
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Не удалось изменить пароль.')
    } finally {
      setPasswordBusy(false)
    }
  }

  const visibleManagedUsers = managedUsers.filter((member) =>
    `${member.display_name ?? ''} ${member.username} ${member.email ?? ''}`
      .toLocaleLowerCase('ru-RU')
      .includes(userSearch.trim().toLocaleLowerCase('ru-RU')),
  )

  return (
    <main className="admin-page">
      <header className="admin-header">
        <a className="logo" href="/">
          <span className="logo-icon"><MapPin size={23} /></span>
          <span><strong>БАШКОРТОСТАН</strong><small>ПАНЕЛЬ УПРАВЛЕНИЯ</small></span>
        </a>
        <a className="admin-back-link" href="/"><ArrowLeft size={16} /> На сайт</a>
      </header>

      <div className="admin-content">
        <div className="admin-eyebrow"><ShieldCheck size={15} /> УПРАВЛЕНИЕ ПОРТАЛОМ</div>
        <div className="admin-title-row">
          <div>
            <h1>Места и сообщество</h1>
            <p>Добавляйте достопримечательности и проверяйте предложения путешественников.</p>
          </div>
          {user?.is_admin && <span className="admin-user-chip">{user.display_name || user.username}</span>}
        </div>

        {authLoading ? (
          <div className="admin-notice">Проверяем доступ…</div>
        ) : profileError ? (
          <div className="admin-access-card">
            <h2>Войдите в аккаунт</h2>
            <p>Панель доступна только авторизованным администраторам.</p>
            <a className="admin-primary-link" href={setupAvailable ? '/setup-admin' : '/login'}>{setupAvailable ? 'Создать первого администратора' : 'Войти в личный кабинет'}</a>
          </div>
        ) : !user?.is_admin ? (
          <div className="admin-access-card">
            <h2>Нужны права администратора</h2>
            <p>Ваш ID аккаунта: <strong>{user?.id}</strong>. Добавьте этот ID в настройку <code>ADMIN_USER_IDS</code> и перезапустите User Service.</p>
            <a className="admin-secondary-link" href="/">Вернуться на сайт</a>
          </div>
        ) : (
          <>
            <div className="admin-tabs" role="tablist" aria-label="Разделы панели администратора">
              <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')} role="tab" aria-selected={tab === 'create'}><Plus size={16} /> Новое место</button>
              <button className={tab === 'comments' ? 'active' : ''} onClick={() => openQueue('comments')} role="tab" aria-selected={tab === 'comments'}>Комментарии <span>очередь</span></button>
              <button className={tab === 'places' ? 'active' : ''} onClick={() => openQueue('places')} role="tab" aria-selected={tab === 'places'}>Предложенные места <span>очередь</span></button>
              <button className={tab === 'users' ? 'active' : ''} onClick={() => { setUsersLoading(true); setQueueError(''); setTab('users') }} role="tab" aria-selected={tab === 'users'}><Users size={15} /> Пользователи</button>
              <button className={tab === 'security' ? 'active' : ''} onClick={() => { setQueueError(''); setTab('security') }} role="tab" aria-selected={tab === 'security'}><KeyRound size={15} /> Безопасность</button>
            </div>

            {tab === 'create' ? (
              <section className="admin-panel">
                <div className="admin-panel-heading">
                  <div><span>КАТАЛОГ</span><h2>Добавить туристическое место</h2></div>
                  <p>Новое место сразу появится на сайте и интерактивной карте.</p>
                </div>
                <form className="admin-form" onSubmit={submitAttraction}>
                  <label>Название места<input required minLength={2} maxLength={200} value={form.name} onChange={(event) => updateForm('name', event.target.value)} placeholder="Например, Шихан Торатау" /></label>
                  <label>Адрес страницы <small>необязательно, создадим из названия</small><input maxLength={220} value={form.slug} onChange={(event) => updateForm('slug', event.target.value)} placeholder="toratau" /></label>
                  <label className="admin-form-wide">Краткое описание<input required minLength={5} maxLength={500} value={form.short_description} onChange={(event) => updateForm('short_description', event.target.value)} placeholder="Короткий текст для карточки в каталоге" /></label>
                  <label>Категория<select required value={form.category_id} onChange={(event) => updateForm('category_id', event.target.value)}><option value="">Выберите категорию</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                  <label>Район или город<select required value={form.region_id} onChange={(event) => updateForm('region_id', event.target.value)}><option value="">Выберите территорию</option>{regions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                  <div className="admin-coordinate-field admin-form-wide">
                    <div><strong>Поставьте отметку на карте</strong><span>Нажмите в нужном месте или перетащите метку.</span></div>
                    <Suspense fallback={<div className="coordinate-picker-loading">Загружаем карту…</div>}>
                      <CoordinatePickerMap
                        value={{
                          latitude: form.latitude.trim() ? Number(form.latitude) : null,
                          longitude: form.longitude.trim() ? Number(form.longitude) : null,
                        }}
                        onChange={(coordinates) => {
                          updateForm('latitude', coordinates.latitude.toFixed(6))
                          updateForm('longitude', coordinates.longitude.toFixed(6))
                        }}
                      />
                    </Suspense>
                  </div>
                  <label className="admin-form-wide">Подробное описание<textarea rows={5} value={form.description} onChange={(event) => updateForm('description', event.target.value)} placeholder="История, особенности и советы для посещения" /></label>
                  <label>Широта<input type="number" min="-90" max="90" step="any" value={form.latitude} onChange={(event) => updateForm('latitude', event.target.value)} placeholder="53.5500" /></label>
                  <label>Долгота<input type="number" min="-180" max="180" step="any" value={form.longitude} onChange={(event) => updateForm('longitude', event.target.value)} placeholder="56.0800" /></label>
                  <label className="admin-form-wide">Адрес<input maxLength={300} value={form.address} onChange={(event) => updateForm('address', event.target.value)} placeholder="Адрес или ориентир" /></label>
                  <label className="admin-form-wide">Ссылка на фотографию<input type="url" maxLength={500} value={form.image_url} onChange={(event) => updateForm('image_url', event.target.value)} placeholder="https://…" /></label>
                  <label>Режим работы<input maxLength={200} value={form.opening_hours} onChange={(event) => updateForm('opening_hours', event.target.value)} placeholder="Круглосуточно" /></label>
                  <label>Стоимость билета<input maxLength={100} value={form.ticket_price} onChange={(event) => updateForm('ticket_price', event.target.value)} placeholder="Бесплатно" /></label>
                  <label>Время на посещение, минут<input type="number" min="1" value={form.duration_minutes} onChange={(event) => updateForm('duration_minutes', event.target.value)} placeholder="180" /></label>
                  <label>Лучший сезон<input maxLength={150} value={form.best_season} onChange={(event) => updateForm('best_season', event.target.value)} placeholder="Весна, лето, осень" /></label>
                  <div className="admin-form-actions admin-form-wide">
                    <div aria-live="polite">{formMessage && <span className="admin-success"><Check size={16} />{formMessage}</span>}{formError && <span className="admin-error">{formError}</span>}</div>
                    <button className="admin-submit" type="submit" disabled={formBusy || !categories.length || !regions.length}>{formBusy ? 'Сохраняем…' : 'Добавить место'}<ArrowLeft className="admin-submit-arrow" size={16} /></button>
                  </div>
                </form>
              </section>
            ) : tab === 'users' ? (
              <section className="admin-panel">
                <div className="admin-panel-heading"><div><span>ДОСТУП</span><h2>Участники и администраторы</h2></div><p>Повышайте участников до администратора и управляйте ролями.</p></div>
                {queueError && <div className="admin-error-banner">{queueError}</div>}
                <label className="admin-user-search"><Search size={16} /><input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="Поиск по имени, логину или email" /></label>
                {usersLoading ? <div className="admin-notice">Загружаем пользователей…</div> : <div className="admin-user-list">
                  {visibleManagedUsers.map((member) => <article className="admin-user-row" key={member.id}>
                    <div className="admin-user-details"><strong>{member.display_name || member.username}</strong><span>{member.email || member.username} · {member.email_verified ? 'email подтверждён' : 'email не подтверждён'}</span></div>
                    <span className={member.is_admin ? 'admin-role-badge is-admin' : 'admin-role-badge'}>{member.is_admin ? 'Администратор' : 'Участник'}</span>
                    <button type="button" className="admin-role-button" onClick={() => openUserProfile(member)}>{selectedUserId === member.id ? 'Скрыть профиль' : 'Профиль и комментарии'}</button>
                    <button type="button" className="admin-role-button" disabled={roleBusyId === member.id || member.id === user.id} onClick={() => changeAdminRole(member)}>{roleBusyId === member.id ? 'Сохраняем…' : member.is_admin ? 'Снять права' : 'Назначить администратором'}</button>
                    {selectedUserId === member.id && <div className="admin-user-profile">
                      {profileLoading ? <div className="admin-notice">Загружаем профиль и комментарии…</div> : profileErrorMessage ? <div className="admin-error-banner">{profileErrorMessage}</div> : selectedProfile && <>
                        <div className="admin-user-profile-heading"><div><span>ПРОФИЛЬ УЧАСТНИКА</span><strong>{selectedProfile.display_name || selectedProfile.username}</strong></div><span>Регистрация: {new Date(selectedProfile.created_at).toLocaleDateString('ru-RU')}</span></div>
                        <dl className="admin-user-profile-facts"><div><dt>Логин</dt><dd>{selectedProfile.username}</dd></div><div><dt>Email</dt><dd>{selectedProfile.email || 'Не указан'}</dd></div><div><dt>Почта</dt><dd>{selectedProfile.email_verified ? 'Подтверждена' : 'Не подтверждена'}</dd></div><div><dt>Роль</dt><dd>{selectedProfile.is_admin ? 'Администратор' : 'Участник'}</dd></div></dl>
                        <div className="admin-user-comments-heading"><strong>Комментарии участника</strong><span>{selectedComments.length}</span></div>
                        {selectedComments.length ? <div className="admin-user-comments">{selectedComments.map((comment) => <article className="admin-user-comment" key={comment.id}><div><strong>{comment.attraction?.name || `Место #${comment.attraction_id ?? '—'}`}</strong><span>{new Date(comment.created_at).toLocaleDateString('ru-RU')} · {comment.status === 'approved' ? 'Опубликован' : comment.status === 'rejected' ? 'Отклонён' : 'На проверке'}</span></div>{comment.rating != null && <small className="admin-review-rating">Оценка: {comment.rating} из 5</small>}<p>{comment.content}</p>{comment.admin_note && <small>Комментарий модератора: {comment.admin_note}</small>}</article>)}</div> : <p className="admin-user-no-comments">Участник пока не оставлял комментариев.</p>}
                      </>}
                    </div>}
                  </article>)}
                  {!visibleManagedUsers.length && <div className="admin-notice">{managedUsers.length ? 'По этому запросу участники не найдены.' : 'Пользователей пока нет.'}</div>}
                </div>}
              </section>
            ) : tab === 'security' ? (
              <section className="admin-panel">
                <div className="admin-panel-heading"><div><span>ЗАЩИТА УЧЁТНОЙ ЗАПИСИ</span><h2>Сменить пароль</h2></div><p>После смены пароля другие активные сеансы будут завершены.</p></div>
                <form className="admin-form admin-password-form" onSubmit={submitPasswordChange}>
                  <label className="admin-form-wide">Текущий пароль<input required type="password" autoComplete="current-password" maxLength={128} value={passwordForm.current} onChange={(event) => setPasswordForm((current) => ({ ...current, current: event.target.value }))} /></label>
                  <label>Новый пароль<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} value={passwordForm.next} onChange={(event) => setPasswordForm((current) => ({ ...current, next: event.target.value }))} /></label>
                  <label>Повторите новый пароль<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} value={passwordForm.confirm} onChange={(event) => setPasswordForm((current) => ({ ...current, confirm: event.target.value }))} /></label>
                  <p className="password-requirements admin-form-wide">От 10 символов и минимум 3 типа: строчные и заглавные буквы, цифры, специальные знаки.</p>
                  <div className="admin-form-actions admin-form-wide"><div aria-live="polite">{passwordMessage && <span className="admin-success"><Check size={16} />{passwordMessage}</span>}{passwordError && <span className="admin-error">{passwordError}</span>}</div><button className="admin-submit" disabled={passwordBusy}>{passwordBusy ? 'Сохраняем…' : 'Обновить пароль'}</button></div>
                </form>
              </section>
            ) : (
              <section className="admin-panel">
                <div className="admin-panel-heading">
                  <div><span>МОДЕРАЦИЯ</span><h2>{tab === 'comments' ? 'Комментарии путешественников' : 'Предложенные места'}</h2></div>
                  <p>Проверяйте содержание и данные перед публикацией.</p>
                </div>
                {queueError && <div className="admin-error-banner">{queueError}</div>}
                {queueLoading ? <div className="admin-notice">Загружаем очередь…</div> : submissions.length === 0 ? (
                  <div className="admin-empty"><span><Check size={20} /></span><h3>Очередь пуста</h3><p>Новые пользовательские предложения появятся здесь.</p></div>
                ) : (
                  <div className="submission-list">
                    {submissions.map((submission) => (
                      <article className="submission-card" key={submission.id}>
                        <div className="submission-meta"><span>Заявка #{submission.id}</span><span>Пользователь #{submission.user_id}</span><time>{new Date(submission.created_at).toLocaleDateString('ru-RU')}</time></div>
                        {submission.name && <h3>{submission.name}</h3>}
                        {submission.attraction && <p className="submission-place">К месту: {submission.attraction.name}</p>}
                        {submission.rating != null && <span className="submission-review-rating">Оценка: {submission.rating} из 5</span>}
                        <p className="submission-content">{submission.content}</p>
                        {submission.latitude != null && submission.longitude != null && <a className="submission-coordinates" href={`/?lat=${submission.latitude}&lon=${submission.longitude}#district-map`}><MapPin size={15} />{submission.latitude.toFixed(4)}, {submission.longitude.toFixed(4)}</a>}
                        <div className="submission-actions">
                          <button className="approve-button" disabled={moderatingId === submission.id} onClick={() => moderate(submission, 'approved')}><Check size={16} />{tab === 'places' ? 'Одобрить и добавить' : 'Одобрить'}</button>
                          <button className="reject-button" disabled={moderatingId === submission.id} onClick={() => { setRejectingId(rejectingId === submission.id ? null : submission.id); setRejectionNote('') }}><X size={16} />Отклонить</button>
                        </div>
                        {rejectingId === submission.id && <div className="submission-rejection"><label>Причина отклонения <span>необязательно</span><textarea rows={2} maxLength={1000} value={rejectionNote} onChange={(event) => setRejectionNote(event.target.value)} placeholder="Коротко объясните решение" /></label><button type="button" className="reject-button" disabled={moderatingId === submission.id} onClick={() => moderate(submission, 'rejected')}>{moderatingId === submission.id ? 'Сохраняем…' : 'Подтвердить отклонение'}</button></div>}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}

export { AdminPage }
