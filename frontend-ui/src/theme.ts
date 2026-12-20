export type TimeOfDay = 'day' | 'night'

function applyTimeAttributes(time: TimeOfDay) {
  const root = document.documentElement
  root.dataset.time = time
  root.dataset.theme = time === 'night' ? 'dark' : 'light'
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute(
    'content',
    time === 'night' ? '#111a20' : '#294635',
  )
}

export function applyTheme(time: TimeOfDay) {
  applyTimeAttributes(time)
  try {
    window.localStorage.setItem('bashgid-theme', time)
  } catch {
    // Theme still changes for this page even when storage is unavailable.
  }
}

export function initializeTheme(): TimeOfDay {
  let savedTheme: string | null = null
  try {
    savedTheme = window.localStorage.getItem('bashgid-theme')
  } catch {
    // Fall back to the visitor's system preference.
  }

  let time: TimeOfDay
  if (savedTheme === 'night' || savedTheme === 'evening' || savedTheme === 'dark') {
    time = 'night'
  } else if (savedTheme === 'day' || savedTheme === 'morning' || savedTheme === 'light') {
    time = 'day'
  } else {
    time = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'
  }

  applyTimeAttributes(time)
  return time
}
