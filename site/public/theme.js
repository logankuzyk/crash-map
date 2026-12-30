// A classic head script sets the palette before the first paint, even on pages without React.
;(() => {
  const key = 'crash-map-theme'
  const device = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  const chrome = document.querySelector('meta[name="theme-color"]')
  let choice
  function recall() {
    try {
      const saved = localStorage.getItem(key)
      if (saved === 'light' || saved === 'dark') choice = saved
    } catch {
      // The browser can deny access to storage.
    }
  }

  function updateChrome() {
    const background = getComputedStyle(root).getPropertyValue('--obsidian').trim()
    if (background) chrome.content = background
  }

  function apply() {
    const theme = choice ?? (device.matches ? 'dark' : 'light')
    if (root.dataset.theme === theme) return
    root.dataset.theme = theme
    updateChrome()
    document.dispatchEvent(new Event('themechange'))
  }

  recall()
  apply()
  // Vite can move the stylesheet after the script in a production build.
  window.addEventListener('load', updateChrome, { once: true })
  device.addEventListener('change', apply)
  // The Back button can show a page as it was left, before the choice changed.
  window.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return
    recall()
    apply()
  })
  document.addEventListener('toggletheme', () => {
    choice = root.dataset.theme === 'light' ? 'dark' : 'light'
    try {
      localStorage.setItem(key, choice)
    } catch {
      // The choice still applies for the lifetime of this page.
    }
    apply()
  })
})()
