import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import fr from './locales/fr.json'

export type Language = 'en' | 'fr'

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ value: Language; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
]

function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'fr'
}

export function resolveInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'en'
  try {
    const raw = window.localStorage.getItem('pl-settings')
    if (raw) {
      const parsed = JSON.parse(raw) as { state?: { language?: unknown } }
      if (isLanguage(parsed?.state?.language)) return parsed.state.language
    }
  } catch {
  }
  const browser = navigator.language?.slice(0, 2).toLowerCase()
  return isLanguage(browser) ? browser : 'en'
}

export function applyLanguage(language: Language): void {
  if (i18n.language !== language) {
    void i18n.changeLanguage(language)
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language
  }
}

const initialLanguage = resolveInitialLanguage()

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    fr: { translation: fr },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
})

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage
}

export default i18n
