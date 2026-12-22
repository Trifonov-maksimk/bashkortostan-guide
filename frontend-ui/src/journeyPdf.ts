import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { clock, lastDay, rub, type Journey, type Summary } from './journeys'
import { distance, duration } from './trips'
import { dateLabel } from './eventUtils'

export function guide(plan: Journey, summary: Summary) {
  const green = '#214c3d', copper = '#974927'
  const warning = (text: string): Content => ({ text, color: copper, fontSize: 10, margin: [0,3,0,0] })
  const heading = (text: string): Content => ({ text, color: green, bold: true, fontSize: 18, margin: [0,20,0,9] })
  const c = summary.amounts
  const content: Content[] = [
    { text: 'БАШГИД    /    МОЁ ПУТЕШЕСТВИЕ', color: copper, characterSpacing: 2, bold: true },
    { text: plan.name || 'Путешествие по Башкортостану', fontSize: 29, color: green, bold: true, margin: [0,12,0,8] },
    dateLabel(plan.start) + ' — ' + dateLabel(lastDay(plan)) + '   ·   ' + (plan.mode === 'auto' ? 'На машине' : 'Пешком'),
    { text: 'Дней ' + plan.days.length + '    /    Человек ' + plan.people + '    /    ' + distance(summary.metres) +
      '    /    ' + rub(summary.total) + ' на всех', bold: true, margin: [0,12,0,10] },
    heading('Расходы группы'),
    'Топливо ' + rub(c.fuel) + '   ·   Билеты ' + rub(c.tickets) + '   ·   Ночлег ' + rub(c.lodging),
    'Питание ' + rub(c.meals) + '   ·   Прочее ' + rub(c.other) + '   ·   На человека ' + rub(summary.total / plan.people),
    ...summary.warnings.map(warning),
  ]
  for (const day of summary.days) {
    content.push(heading('День ' + (day.index + 1) + '    /    ' + dateLabel(day.date)),
      { text: day.time + '   ' + (day.origin?.name ?? 'Старт') +
        (day.result ? '    ·    ' + distance(day.result.route.distance) + '    ·    ' + duration(day.result.route.duration) : ''),
        color: green, bold: true, margin: [0,0,0,6] }, ...day.warnings.map(warning))
    if (day.rows.length) content.push({
      layout: 'lightHorizontalLines', table: { widths: [92, '*'], dontBreakRows: true,
        body: day.rows.map(r => [{ text: clock(r.start) + ' – ' + clock(r.end), color: copper, bold: true },
          { stack: [{ text: r.name, bold: true }, r.venue,
            r.road ? 'Дорога до остановки · ' + distance(r.road.distance) + ' · ' + duration(r.road.duration) : '',
            ...r.issues.map(warning)] }]) },
    })
    else content.push('Свободный день')
  }
  if (plan.checklist.length) content.push(heading('Список вещей'), ...plan.checklist.map(task => (task.done ? '[+]  ' : '[   ]  ') + task.title))
  const doc: TDocumentDefinitions = {
    pageSize: 'A4', pageMargins: [44,44,44,60], defaultStyle: { color: '#243c32', fontSize: 11, lineHeight: 1.25 },
    content, footer: (n, total) => ({ text: 'БАШГИД    /    Время Уфы, без пробок    /    © OpenStreetMap contributors    /    ' + n + ' из ' + total,
      alignment: 'center', fontSize: 9, color: green, margin: [0,15,0,0] }),
  }
  pdfMake.createPdf(doc, undefined, undefined, fonts).download('bashgid-guide.pdf')
}
