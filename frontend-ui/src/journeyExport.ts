import { clock, type Journey, type Summary } from './journeys.ts'

function stamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}
const escape = (s: string) => s.replaceAll('\\', '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, '\\$&')

// iCalendar content lines are folded at 75 octets, including the continuation space.
function fold(s: string) {
  const encoder = new TextEncoder()
  let bytes = 0, text = ''
  for (const char of s) {
    const n = encoder.encode(char).length
    if (bytes + n > 75) { text += '\r\n '; bytes = 1 }
    text += char
    bytes += n
  }
  return text
}

export function calendar(plan: Journey, summary: Summary, key: string, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//BashGid//Journey//RU','CALSCALE:GREGORIAN']
  for (const day of summary.days) {
    const base = Date.parse(day.date + 'T00:00:00+05:00')
    const time = (minutes: number) => stamp(new Date(base + minutes * 60000))
    day.rows.forEach((row, i) => {
      lines.push('BEGIN:VEVENT', 'UID:' + key + '-' + day.index + '-' + i + '@bashgid.local',
        'DTSTAMP:' + stamp(now), 'DTSTART:' + time(row.start), 'DTEND:' + time(Math.max(row.end, row.start + 1)),
        'SUMMARY:' + escape(row.name), 'LOCATION:' + escape(row.venue),
        ...(row.cancelled ? ['STATUS:CANCELLED'] : []),
        'DESCRIPTION:' + escape([plan.name, ...day.warnings, ...row.issues].join('\n')), 'END:VEVENT')
    })
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

export function sharedPlan(plan: Journey, summary: Summary) {
  return [plan.name, 'БашГид · время Уфы', ...summary.days.flatMap(day => [
    '', 'День ' + (day.index + 1) + ' · ' + day.date,
    ...day.rows.map(row => clock(row.start) + '–' + clock(row.end) + ' ' + row.name +
      (row.venue ? ' · ' + row.venue : '') + (row.issues.length ? ' (' + row.issues.join(' ') + ')' : '')),
    ...day.warnings,
  ])].join('\n')
}

export function downloadCalendar(content: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }))
  link.download = 'bashgid.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
