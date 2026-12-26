import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'agronode.theme'
const listeners = new Set<() => void>()

function loadTheme(): Theme {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

let currentTheme = loadTheme()

function applyTheme() {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = currentTheme
}

export function setTheme(theme: Theme) {
  currentTheme = theme
  try {
    window.localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Persisting the choice is best-effort.
  }
  applyTheme()
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => currentTheme, () => currentTheme)
}

applyTheme()
