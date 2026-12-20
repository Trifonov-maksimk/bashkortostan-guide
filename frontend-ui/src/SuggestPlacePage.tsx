import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, MapPin, Mountain } from 'lucide-react'
import { fetchCategories, fetchRegions, submitPlaceSuggestion, type Category, type Region } from './tourismApi'
import { ThemeToggle } from './ThemeToggle'

function SuggestPlacePage() {
  const [categories, setCategories] = useState<Category[]>([])
  const [regions, setRegions] = useState<Region[]>([])
  const [form, setForm] = useState({ name: '', content: '', photos: '', extra_info: '', category_id: '', region_id: '', latitude: '', longitude: '' })
  const [lookupError, setLookupError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetchCategories().then(setCategories).catch(() => setLookupError(true))
    const regionId = new URLSearchParams(location.search).get('region')
    fetchRegions().then(items => {
      setRegions(items)
      if (regionId && items.some(item => String(item.id) === regionId)) {
        setForm(current => current.region_id ? current : { ...current, region_id: regionId })
      }
    }).catch(() => setLookupError(true))
  }, [])

  const update = (field: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [field]: value }))
    setMessage('')
    setError('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await submitPlaceSuggestion({
        name: form.name.trim(),
        content: form.content.trim(),
        photos: form.photos.split('\n').map(value => value.trim()).filter(Boolean),
        extra_info: form.extra_info.trim(),
        category_id: Number(form.category_id),
        region_id: Number(form.region_id),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
      })
      setForm({ name: '', content: '', photos: '', extra_info: '', category_id: '', region_id: '', latitude: '', longitude: '' })
      setMessage('Спасибо! Точка отправлена администраторам на проверку.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось отправить место.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="community-page">
      <header className="community-header">
        <a className="logo" href="/">
          <span className="logo-icon"><Mountain size={24} /></span>
          <span><strong>БАШКОРТОСТАН</strong><small>ТЕРРИТОРИЯ ОТКРЫТИЙ</small></span>
        </a>
        <div className="header-tools"><ThemeToggle /><a className="community-back" href="/#places"><ArrowLeft size={16} /> К местам</a></div>
      </header>
      <section className="community-page-content">
        <div className="community-page-eyebrow"><MapPin size={15} /> ВАШЕ ОТКРЫТИЕ</div>
        <h1>Предложить место</h1>
        <p className="community-page-intro">Поделитесь точкой, которая стоит внимания. После проверки она появится в путеводителе и на карте.</p>
        <form className="community-suggest-form" onSubmit={submit}>
          <label>Название места<input required minLength={2} maxLength={200} value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Например, озеро или смотровая площадка" /></label>
          <label>Почему стоит приехать?<textarea required minLength={5} maxLength={3000} rows={5} value={form.content} onChange={(event) => update('content', event.target.value)} placeholder="Опишите место и поделитесь полезной информацией" /></label>
          <label>Фотографии · до 8 HTTPS-ссылок, по одной на строке<textarea rows={3} maxLength={4008} value={form.photos} onChange={event => update('photos', event.target.value)} placeholder="https://…" /></label>
          <label>Как добраться и что взять с собой<textarea rows={3} maxLength={1500} value={form.extra_info} onChange={event => update('extra_info', event.target.value)} /></label>
          <div className="community-suggest-grid">
            <label>Категория<select required value={form.category_id} onChange={(event) => update('category_id', event.target.value)}><option value="">Выберите категорию</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Район или город<select required value={form.region_id} onChange={(event) => update('region_id', event.target.value)}><option value="">Выберите территорию</option>{regions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Широта<input required type="number" min="-90" max="90" step="any" value={form.latitude} onChange={(event) => update('latitude', event.target.value)} placeholder="53.5500" /></label>
            <label>Долгота<input required type="number" min="-180" max="180" step="any" value={form.longitude} onChange={(event) => update('longitude', event.target.value)} placeholder="56.0800" /></label>
          </div>
          <p className="community-coordinate-help">Координаты можно скопировать из карты или навигатора.</p>
          {lookupError && <p role="alert">Не удалось загрузить справочники. <a href="/suggest-place">Попробовать снова</a></p>}
          <div className="community-form-footer">
            <div aria-live="polite">
              {message && <span className="community-success">{message}</span>}
              {error && <span className="community-error">{error}. <a href="/login">Войти в кабинет</a></span>}
            </div>
            <button className="button-primary" type="submit" disabled={busy || !categories.length || !regions.length}>{busy ? 'Отправляем…' : 'Отправить на проверку'}</button>
          </div>
        </form>
      </section>
    </main>
  )
}

export { SuggestPlacePage }
