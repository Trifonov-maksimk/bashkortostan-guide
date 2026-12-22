import type { VisitInfo } from './tourismApi'
import { today } from './traveler'

const levels = { easy: 'Лёгкая', moderate: 'Средняя', hard: 'Высокая' }
const access = { yes: 'Да', no: 'Нет', limited: 'С ограничениями' }
const options = [
  ['difficulty', 'Сложность', levels], ['children', 'С детьми', access],
  ['pets', 'С животными', access], ['mobility', 'Доступно маломобильным посетителям', access],
] as const
const fields = [['equipment', 'Что взять с собой'], ['signal', 'Мобильная связь'], ['restrictions', 'Ограничения и условия']] as const
const periods = [
  ['closed_months', 'Закрыто по месяцам', ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'], 1],
  ['closed_days', 'Выходные дни', ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'], 0],
] as const

export function VisitorEditor({ info, update }: { info: VisitInfo; update: (info: VisitInfo) => void }) {
  return <details className="admin-form-wide admin-access">
    <summary>Условия посещения и дата проверки</summary>
    <div className="visitor-fields">
      {options.map(([key, label, choices]) => <label key={key}>{label}
        <select value={info[key] ?? ''} onChange={e => update({ ...info, [key]: e.target.value || null })}>
          <option value="">Нет сведений</option>
          {Object.entries(choices).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
      </label>)}
      {fields.map(([key, label]) => <label key={key}>{label}
        <textarea rows={2} maxLength={key === 'signal' ? 250 : 500} value={info[key] ?? ''}
          onChange={e => update({ ...info, [key]: e.target.value || null })} />
      </label>)}
      {periods.map(([key, title, labels, offset]) => {
        const selected = info[key] ?? []
        return <fieldset key={key}><legend>{title}</legend>
          {labels.map((label, i) => {
            const value = i + offset
            const active = selected.includes(value)
            return <button type="button" key={label} aria-pressed={active} onClick={() => update({ ...info,
              [key]: active ? selected.filter(v => v !== value) : [...selected, value] })}>{label}</button>
          })}
        </fieldset>
      })}
      <label>Источник условий<input type="url" pattern="https://.+" placeholder="https://" maxLength={1000}
        value={info.source ?? ''} onChange={e => update({ ...info, source: e.target.value || null })} /></label>
      <label>Дата проверки<input type="date" max={today()} value={info.checked ?? ''}
        onChange={e => update({ ...info, checked: e.target.value || null })} /></label>
    </div>
  </details>
}

export function VisitorDetails({ info }: { info: VisitInfo }) {
  return <>
    {options.map(([key, label, choices]) => info[key] && <div key={key}><dt>{label}</dt>
      <dd>{Object.entries(choices).find(([id]) => id === info[key])?.[1]}</dd></div>)}
    {fields.map(([key, label]) => info[key] && <div key={key}><dt>{label}</dt><dd>{info[key]}</dd></div>)}
    {periods.map(([key, label, labels, offset]) => !!info[key]?.length && <div key={key}>
      <dt>{label}</dt><dd>{labels.filter((_, i) => info[key]?.includes(i + offset)).join(', ')}</dd></div>)}
    {info.checked && <div><dt>Проверено</dt><dd>{info.checked.split('-').reverse().join('.')}</dd></div>}
    {info.source && <div><dt>Источник</dt><dd><a href={info.source} target="_blank" rel="noreferrer">Условия посещения ↗</a></dd></div>}
  </>
}
