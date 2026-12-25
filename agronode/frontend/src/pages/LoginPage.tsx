import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'

import { login, saveSession } from '../features/auth'
import { LogoMark, Wordmark } from '../components/Logo'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { useI18n } from '../i18n'

export function LoginPage() {
  const { t } = useI18n()
  const [email, setEmail] = useState(import.meta.env.VITE_DEFAULT_LOGIN_EMAIL ?? '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError('')

    try {
      const session = await login({ email, password })
      saveSession(session)
      if (session.role === 'admin') {
        navigate('/admin', { replace: true })
      } else {
        navigate('/org', { replace: true })
      }
    } catch {
      setError(t('login.invalid'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login">
      <main>
        <div>
          <h1><Wordmark /></h1>
          <p>{t('login.subtitle')}</p>
        </div>
        <form onSubmit={handleSubmit}>
          <label className="field">
            {t('login.email')}
            <input className="control" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <div className="field">
            <label htmlFor="password">{t('login.password')}</label>
            <div className="password">
              <input
                id="password"
                className="control"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'login-error' : undefined}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="link"
                aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                onClick={() => setShowPassword((previous) => !previous)}
              >
                {showPassword ? t('login.hide') : t('login.show')}
              </button>
            </div>
          </div>
          {error && <p id="login-error" role="alert" className="error-text">{error}</p>}
          <button type="submit" className="button button-primary" disabled={loading}>
            {loading ? t('login.submitting') : t('login.submit')}
          </button>
          <div className="login-language">
            <span aria-hidden="true">{t('common.language')}</span>
            <LanguageSwitcher />
          </div>
        </form>
      </main>
      <div className="login-art"><LogoMark /></div>
    </div>
  )
}
