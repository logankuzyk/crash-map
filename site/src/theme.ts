export type Theme = 'dark' | 'light'

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function subscribeTheme(listener: () => void) {
  document.addEventListener('themechange', listener)
  return () => document.removeEventListener('themechange', listener)
}

export function toggleTheme() {
  document.dispatchEvent(new Event('toggletheme'))
}
