import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { applyTheme, type TimeOfDay } from './theme'

export function ThemeToggle() {
  const [time, setTime] = useState<TimeOfDay>(() =>
    document.documentElement.dataset.time === 'night' ? 'night' : 'day')
  const nextTime = time === 'day' ? 'night' : 'day'
  const label = nextTime === 'night' ? 'Включить ночную тему' : 'Включить дневную тему'

  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        applyTheme(nextTime)
        setTime(nextTime)
      }}
    >
      <Sun className="theme-toggle-day" size={19} aria-hidden="true" />
      <Moon className="theme-toggle-night" size={18} aria-hidden="true" />
    </button>
  )
}
