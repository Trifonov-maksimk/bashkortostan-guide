import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import { USER_API } from './tourismApi'
import { ThemeToggle } from './ThemeToggle'

type AuthMode = 'login' | 'register' | 'verify' | 'bootstrap' | 'forgot' | 'reset'

function strength(password: string) {
  const groups = [
    /[a-zа-яё]/u.test(password),
    /[A-ZА-ЯЁ]/u.test(password),
    /\d/u.test(password),
    /[^\p{L}\p{N}]/u.test(password),
  ].filter(Boolean).length
  const score = Number(password.length >= 10)
    + Number(password.length >= 14)
    + groups
  return { groups, score: Math.min(6, score), strong: password.length >= 10 && groups >= 3 && score >= 4 }
}

async function postAuth<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${USER_API}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => ({})) as { detail?: string | Array<{ msg?: string }>; message?: string }
  if (!response.ok) {
    const detail = Array.isArray(result.detail)
      ? result.detail.map((item) => item.msg).filter(Boolean).join('. ')
      : result.detail
    throw new Error(detail || 'Не удалось выполнить запрос. Попробуйте ещё раз.')
  }
  return result as T
}

function AuthPage({ mode }: { mode: AuthMode }) {
  const [email, setEmail] = useState(mode === 'bootstrap' ? 'admin@bashkortostan.test' : '')
  const [displayName, setDisplayName] = useState(mode === 'bootstrap' ? 'Администратор' : '')
  const [password, setPassword] = useState('')
  const [passwordAgain, setPasswordAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(() => mode === 'reset' && !new URLSearchParams(window.location.search).get('token')
    ? 'В ссылке нет токена восстановления. Запросите новое письмо.'
    : '')
  const [message, setMessage] = useState('')
  const [registered, setRegistered] = useState(false)
  const [resetComplete, setResetComplete] = useState(false)
  const [resendOpen, setResendOpen] = useState(false)
  const [bootstrapUnavailable, setBootstrapUnavailable] = useState(false)
  const [bootstrapChecking, setBootstrapChecking] = useState(mode === 'bootstrap')
  const verificationToken = useState(() => new URLSearchParams(window.location.search).get('token') || '')[0]
  const resetToken = useState(() => new URLSearchParams(window.location.search).get('token') || '')[0]
  const [verificationState, setVerificationState] = useState<'checking' | 'success' | 'error'>(
    () => verificationToken ? 'checking' : 'error',
  )
  const passwordQuality = strength(password)

  useEffect(() => {
    if (mode !== 'bootstrap') return
    fetch(`${USER_API}/auth/admin-setup-status`)
      .then((response) => response.json() as Promise<{ available?: boolean }>)
      .then((result) => setBootstrapUnavailable(!result.available))
      .catch(() => setBootstrapUnavailable(true))
      .finally(() => setBootstrapChecking(false))
  }, [mode])

  useEffect(() => {
    if (mode !== 'verify' || !verificationToken) return
    let active = true
    const cleanUrl = `${window.location.pathname}${window.location.hash}`
    window.history.replaceState(null, '', cleanUrl)
    postAuth<{ message: string }>('/auth/verify-email', { token: verificationToken })
      .then((result) => {
        if (active) {
          setMessage(result.message)
          setVerificationState('success')
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : 'Ссылка недействительна или устарела.')
          setVerificationState('error')
        }
      })
    return () => { active = false }
  }, [mode, verificationToken])

  useEffect(() => {
    if (mode !== 'reset') return
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
  }, [mode, resetToken])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (mode === 'forgot') {
        const result = await postAuth<{ message: string }>('/auth/forgot-password', { email: email.trim() })
        setRegistered(true)
        setMessage(result.message)
      } else if (mode === 'reset') {
        if (!resetToken) throw new Error('В ссылке нет токена восстановления. Запросите новое письмо.')
        if (password !== passwordAgain) throw new Error('Пароли не совпадают.')
        if (!passwordQuality.strong) throw new Error('Усильте пароль: длина от 10 символов и минимум 3 типа символов.')
        const result = await postAuth<{ message: string }>('/auth/reset-password', { token: resetToken, new_password: password })
        setResetComplete(true)
        setMessage(result.message)
      } else if (mode === 'register' || mode === 'bootstrap') {
        if (password !== passwordAgain) throw new Error('Пароли не совпадают.')
        if (!passwordQuality.strong) throw new Error('Усильте пароль: длина от 10 символов и минимум 3 типа символов.')
        const result = await postAuth<{ message: string }>(mode === 'bootstrap' ? '/auth/bootstrap-admin' : '/auth/register', {
          email: email.trim(),
          display_name: displayName.trim() || null,
          password,
        })
        setRegistered(true)
        setMessage(result.message)
      } else {
        await postAuth('/auth/login', { email: email.trim(), password })
        const next = new URLSearchParams(window.location.search).get('next')
        const back = new URLSearchParams(window.location.search).get('return')
        const local = back && /^\/(?:places\/[^/?#\\]+|routes\/(?:mine\/)?\d+|journeys(?:\/(?:new|\d+))?|join|notifications|community(?:\/[a-f0-9]{32})?|)(?:[?#].*)?$/.test(back)
        window.location.assign(local ? back : next === 'trip' ? '/routes/new?draft=1' : next === 'trips' ? '/routes/mine' : '/account')
      }
    } catch (reason) {
      const errorMessage = reason instanceof Error ? reason.message : 'Не удалось выполнить запрос.'
      if (mode === 'register' && errorMessage.includes('Аккаунт создан')) {
        setRegistered(true)
        setMessage(errorMessage)
      } else {
        setError(errorMessage)
      }
      if (mode === 'login' && reason instanceof Error && reason.message.toLowerCase().includes('подтверд')) {
        setResendOpen(true)
      }
    } finally {
      setBusy(false)
    }
  }

  const resend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await postAuth<{ message: string }>('/auth/resend-verification', { email: email.trim() })
      setMessage(result.message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось отправить письмо.')
    } finally {
      setBusy(false)
    }
  }

  const isRegister = mode === 'register' || mode === 'bootstrap'
  const isBootstrap = mode === 'bootstrap'
  const isForgot = mode === 'forgot'
  const isReset = mode === 'reset'
  const needsNewPassword = isRegister || isReset
  const title = isBootstrap ? 'Первый администратор' : isRegister ? 'Создать аккаунт' : isForgot ? 'Восстановить пароль' : isReset ? 'Новый пароль' : 'С возвращением'

  return (
    <main className="auth-page">
      <header className="auth-header">
        <a className="logo" href="/">
          <span className="logo-icon"><span className="auth-logo-mark">Б</span></span>
          <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span>
        </a>
        <div className="header-tools"><ThemeToggle /><a className="community-back" href="/"><ArrowLeft size={16} /> На главную</a></div>
      </header>

      <section className="auth-card-wrap">
        {mode === 'verify' ? (
          <div className="auth-card auth-result-card" aria-live="polite">
            <span className={verificationState === 'success' ? 'auth-icon success' : 'auth-icon'}>
              {verificationState === 'success' ? <Check size={22} /> : <Mail size={22} />}
            </span>
            <span className="auth-eyebrow">ПОДТВЕРЖДЕНИЕ EMAIL</span>
            <h1>{verificationState === 'checking' ? 'Проверяем ссылку' : verificationState === 'success' ? 'Email подтверждён' : 'Не получилось подтвердить'}</h1>
            <p>{verificationState === 'checking' ? 'Это займёт всего пару секунд.' : verificationState === 'success' ? message : error || 'В ссылке нет токена подтверждения.'}</p>
            {verificationState !== 'checking' && <a className="auth-primary-link" href="/login">Перейти ко входу</a>}
          </div>
        ) : isForgot && registered ? (
          <div className="auth-card auth-result-card" aria-live="polite">
            <span className="auth-icon"><Mail size={22} /></span>
            <span className="auth-eyebrow">ВОССТАНОВЛЕНИЕ ДОСТУПА</span>
            <h1>Проверьте почту</h1>
            <p>{message}</p>
            <p className="auth-muted">Если письмо не пришло, проверьте папку «Спам». Для защиты аккаунтов мы показываем одинаковый ответ для любого адреса.</p>
            <a className="auth-primary-link" href="/login">Вернуться ко входу</a>
          </div>
        ) : isReset && resetComplete ? (
          <div className="auth-card auth-result-card" aria-live="polite">
            <span className="auth-icon success"><Check size={22} /></span>
            <span className="auth-eyebrow">ВОССТАНОВЛЕНИЕ ДОСТУПА</span>
            <h1>Пароль изменён</h1>
            <p>{message}</p>
            <a className="auth-primary-link" href="/login">Перейти ко входу</a>
          </div>
        ) : registered ? (
          <div className="auth-card auth-result-card" aria-live="polite">
            <span className="auth-icon"><Mail size={22} /></span>
            <span className="auth-eyebrow">{isBootstrap ? 'ПЕРВИЧНАЯ НАСТРОЙКА' : 'ЕЩЁ ОДИН ШАГ'}</span>
            <h1>Проверьте почту</h1>
            <p>{message || `Мы отправили ссылку для подтверждения на ${email}.`}</p>
            <p className="auth-muted">Проверьте также папку «Спам». Ссылка действует 24 часа. В локальной разработке письмо доступно в <a href="http://localhost:8025" target="_blank" rel="noreferrer">Mailpit</a>.</p>
            <form className="auth-resend-form" onSubmit={resend}>
              <input type="hidden" value={email} readOnly />
              <button type="submit" disabled={busy}>{busy ? 'Отправляем…' : 'Отправить письмо ещё раз'}</button>
            </form>
            {error && <p className="auth-error">{error}</p>}
            <a className="auth-text-link" href="/login">Вернуться ко входу</a>
          </div>
        ) : (
          <div className="auth-card">
            <div className="auth-card-heading">
              <span className="auth-icon"><LockKeyhole size={21} /></span>
              <span className="auth-eyebrow">{isBootstrap ? 'ПЕРВИЧНАЯ НАСТРОЙКА' : 'ЛИЧНЫЙ КАБИНЕТ УЧАСТНИКА'}</span>
              <h1>{title}</h1>
              <p>{isBootstrap ? 'Создайте защищённую учётную запись администратора. Надёжный пароль задаёте вы.' : isRegister ? 'Сохраняйте свои предложения и делитесь открытиями.' : isForgot ? 'Укажите email аккаунта — отправим ссылку для смены пароля.' : isReset ? 'Придумайте надёжный пароль для своего аккаунта.' : 'Войдите, чтобы увидеть профиль и свои предложения.'}</p>
            </div>

            {isBootstrap && bootstrapChecking ? <div className="admin-notice">Проверяем доступность первичной настройки…</div> : isBootstrap && bootstrapUnavailable ? <div className="auth-error" role="alert">Первичная настройка уже закрыта или доступна только локально. Войдите под существующим администратором.</div> : <>
            {!isBootstrap && !isForgot && !isReset && <a className="auth-vk-button" href={`${USER_API}/auth/vk/start`}>
              <span className="vk-mark">vk</span>Продолжить с VK ID
            </a>}
            {!isBootstrap && !isForgot && !isReset && <div className="auth-divider"><span>или по электронной почте</span></div>}

            <form className="auth-form" onSubmit={submit}>
              {isRegister && !isBootstrap && (
                <label>Как к вам обращаться <span>необязательно</span>
                  <input maxLength={150} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Имя или псевдоним" autoComplete="name" />
                </label>
              )}
              {!isReset && <label>Электронная почта
                <input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
              </label>}
              {!isForgot && <label>Пароль
                <input required type="password" autoComplete={needsNewPassword ? 'new-password' : 'current-password'} minLength={needsNewPassword ? 10 : undefined} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={needsNewPassword ? 'Не менее 10 символов' : 'Введите пароль'} />
              </label>}
              {needsNewPassword && (
                <>
                  <div className="password-meter" aria-live="polite">
                    <div className="password-meter-bars" aria-label={`Надёжность пароля: ${passwordQuality.score} из 6`}>
                      {Array.from({ length: 6 }, (_, index) => <span key={index} className={index < passwordQuality.score ? `filled level-${passwordQuality.score}` : ''} />)}
                    </div>
                    <span>{password ? passwordQuality.strong ? 'Надёжный пароль' : 'Добавьте разные типы символов' : 'Уровень надёжности пароля'}</span>
                  </div>
                  <p className="password-requirements">От 10 символов, используйте минимум 3 типа: строчные и заглавные буквы, цифры, специальные знаки.</p>
                  <label>Повторите пароль
                    <input required type="password" autoComplete="new-password" maxLength={128} value={passwordAgain} onChange={(event) => setPasswordAgain(event.target.value)} placeholder="Введите пароль ещё раз" />
                  </label>
                </>
              )}
              {error && <p className="auth-error" role="alert">{error}</p>}
              {message && <p className="auth-success" role="status">{message}</p>}
              <button className="auth-submit" type="submit" disabled={busy || (needsNewPassword && !passwordQuality.strong)}>
                {busy ? 'Подождите…' : isBootstrap ? 'Создать администратора' : isRegister ? 'Зарегистрироваться' : isForgot ? 'Отправить ссылку' : isReset ? 'Сохранить пароль' : 'Войти'}
              </button>
            </form>

            {mode === 'login' && <a className="auth-text-link auth-forgot-link" href="/forgot-password">Забыли пароль?</a>}

            {!isRegister && resendOpen && (
              <form className="auth-resend-inline" onSubmit={resend}>
                <span>Не пришло письмо подтверждения?</span>
                <button type="submit" disabled={busy}>Отправить повторно</button>
              </form>
            )}

            <div className="auth-switch">
              {isBootstrap ? <a href="/admin">Вернуться в панель</a> : isRegister ? <>Уже есть аккаунт? <a href="/login">Войти</a></> : isForgot || isReset ? <a href="/login">Вернуться ко входу</a> : <>Впервые у нас? <a href="/register">Создать аккаунт</a></>}
            </div>
            {!isForgot && <p className="auth-privacy"><ShieldCheck size={14} />Ваш пароль хранится в защищённом виде.</p>}
            </>}
          </div>
        )}
      </section>
    </main>
  )
}

export { AuthPage }
