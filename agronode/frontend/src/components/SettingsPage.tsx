import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { setTheme, useTheme, type Theme } from '../theme'
import { LanguageSwitcher } from './LanguageSwitcher'

type Props = {
  account: string
  /** Shown only to administrators. */
  organizationControl?: ReactNode
  onLogout: () => void
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div><h2>{title}</h2><p>{text}</p></div>
      <div className="settings-control">{children}</div>
    </div>
  )
}

export function SettingsPage({ account, organizationControl, onLogout }: Props) {
  const { t } = useI18n()
  const theme = useTheme()
  const themes: [Theme, string][] = [['dark', t('settings.themeDark')], ['light', t('settings.themeLight')]]

  return (
    <div className="settings">
      {organizationControl && (
        <Row title={t('dash.organization')} text={t('settings.organizationHint')}>{organizationControl}</Row>
      )}
      <Row title={t('common.language')} text={t('settings.languageHint')}><LanguageSwitcher /></Row>
      <Row title={t('settings.theme')} text={t('settings.themeHint')}>
        <div role="radiogroup" aria-label={t('settings.theme')} className="check-list">
          {themes.map(([value, label]) => (
            <label key={value} className="check">
              <input type="radio" name="theme" checked={theme === value} onChange={() => setTheme(value)} />
              {label}
            </label>
          ))}
        </div>
      </Row>
      <Row title={t('settings.account')} text={account}>
        <button type="button" className="button" onClick={onLogout}>{t('settings.logout')}</button>
      </Row>
    </div>
  )
}
