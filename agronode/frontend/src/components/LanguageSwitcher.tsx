import { LANGUAGES, useI18n, type Language } from '../i18n'

export function LanguageSwitcher() {
  const { t, language, setLanguage } = useI18n()

  return (
    <select
      className="control"
      value={language}
      onChange={(event) => setLanguage(event.target.value as Language)}
      aria-label={t('common.language')}
    >
      {LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
    </select>
  )
}
