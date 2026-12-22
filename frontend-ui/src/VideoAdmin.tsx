import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, Play, Plus, Trash2 } from 'lucide-react'
import { ThemeToggle } from './ThemeToggle'
import { fetchAllPlaces, fetchRegions, resolvePhotoUrl, sendJson, uploadPlacePhoto, type Attraction, type Region } from './tourismApi'
import { tripRequest } from './trips'
import { feedUrl, filterVideos, videoDraft, vkGroup, type Player, type Video, type VideoDraft } from './videos'
import './trips.css'
import './videos.css'

type Library = { items: Video[]; places: Attraction[]; regions: Region[] }

export default function VideoAdmin() {
  const [data, setData] = useState<Library>()
  const [id, setId] = useState<number>()
  const [draft, setDraft] = useState(() => videoDraft())
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [preview, setPreview] = useState<Player>()
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const editor = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    const signal = ctrl.signal
    tripRequest<Video[]>('/admin/videos', { signal, cache: 'no-store' }).then(async items => {
      const [places, regions] = await Promise.all([fetchAllPlaces(signal), fetchRegions(signal)])
      if (!signal.aborted) setData({ items, places, regions })
    }).catch(e => { if (!signal.aborted) setError(e.message) })
    return () => ctrl.abort()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function change(patch: Partial<VideoDraft>) {
    if ('source' in patch) setPreview(undefined)
    setDraft(prev => ({ ...prev, ...patch }))
    setDirty(true); setError(''); setNotice('')
  }
  function select(item?: Video) {
    setId(item?.id); setDraft(videoDraft(item)); setPreview(undefined)
    setDirty(false); setError(''); setNotice('')
  }
  function open(item?: Video) {
    if (dirty && !confirm('Закрыть форму без сохранения изменений?')) return
    select(item)
    editor.current?.scrollIntoView({ block: 'start' })
  }
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('')
    try { await action() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!data) return
    void run(async () => {
      const saved = await sendJson<Video>('/admin/videos' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', draft)
      const items = [...data.items.filter(v => v.id !== id), saved].sort((a,b) => a.position-b.position || b.id-a.id)
      setData({ ...data, items }); select(saved)
      setNotice(saved.published ? 'Видео опубликовано.' : 'Черновик сохранён.')
    })
  }
  function remove() {
    if (!data || !id || !confirm('Удалить этот ролик из БашГида? Оригинал ВК сохранится.')) return
    void run(async () => {
      await tripRequest('/admin/videos/' + id, { method: 'DELETE' })
      setData({ ...data, items: data.items.filter(v => v.id !== id) })
      select(); setNotice('Ролик удалён из видеотеки.')
    })
  }
  const selected = data?.items.find(v => v.id === id)
  const place = data?.places.find(p => p.id === draft.attraction_id)
  const photo = draft.cover || place?.image_url
  const filtered = data ? filterVideos(data.items, 0, search).filter(v =>
    status === 'all' || (status === 'featured' ? v.featured && v.published : v.published === (status === 'live'))) : []
  return <main className="trip-page video-admin">
    <header className="place-page-header">
      <a className="inline-link" href="/admin"><ArrowLeft size={15} />Админка</a>
      <div className="header-tools"><a className="inline-link" href={feedUrl}>Видео ↗</a><ThemeToggle /></div>
    </header>
    <div className="trip-body">
      <div className="trip-title"><div><span className="section-label">БАШКОРТОСТАН В КАДРЕ</span><h1>Видеотека</h1></div>
        {data && <button className="button-primary" disabled={busy} onClick={() => open()}><Plus size={17} />Новый ролик</button>}</div>
      {!data ? error ? <p role="alert">{error} <a className="inline-link" href="/login">Войти ↗</a></p> : <p>Открываем видеотеку…</p> :
        <div className="video-editor" inert={busy}>
          <section className="trip-panel">
            <h2>Все ролики · {data.items.length}</h2>
            <input type="search" value={search} placeholder="Название, место или район" aria-label="Найти ролик" onChange={e => setSearch(e.target.value)} />
            <select aria-label="Статус в списке" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="all">Все статусы</option><option value="live">Опубликованы</option>
              <option value="draft">Черновики</option><option value="featured">На главной</option>
            </select>
            <div className="video-index">
              {filtered.map(v => <button type="button" key={v.id} aria-pressed={v.id === id} onClick={() => open(v)}>
                <strong>{v.title}</strong><small>{v.position} · {v.place?.active === false ? 'Место в архиве' : !v.published ? 'Черновик' : v.featured ? 'На главной' : 'Опубликован'}</small>
              </button>)}
              {!filtered.length && <p>{data.items.length ? 'Нет подходящих видео.' : 'Добавьте первый ролик из ВК. Сначала его можно сохранить в черновиках.'}</p>}
            </div>
            <a className="inline-link" href={vkGroup} target="_blank" rel="noopener noreferrer">Открыть сообщество ВК ↗</a>
          </section>
          <form ref={editor} className="trip-panel" onSubmit={submit}>
            <h2>{id ? 'Изменить ролик' : 'Новый ролик'}</h2>
            <label className="trip-field">Ссылка ВК или код встраивания
              <textarea required rows={3} maxLength={4096} value={draft.source} placeholder="https://vk.ru/clip… или <iframe …>"
                onChange={e => change({ source: e.target.value })} /></label>
            <small>Если по ссылке видео не играет, откройте «Поделиться» в ВК и вставьте код для встраивания. До публикации проверьте доступность для гостей.</small>
            <div className="video-actions">
              <button type="button" disabled={!draft.source.trim()} onClick={() => preview ? setPreview(undefined) :
                run(async () => setPreview(await sendJson<Player>('/admin/videos/preview', 'POST', { source: draft.source })))}>
                <Play size={16} />{preview ? 'Закрыть просмотр' : 'Проверить плеер'}</button>
              {(preview || (selected && draft.source === selected.player)) && <a className="inline-link" target="_blank" rel="noopener noreferrer"
                href={draft.source === selected?.player ? selected.original : preview?.original ?? selected?.original}>Оригинал ВК ↗</a>}
            </div>
            {preview && <iframe className={draft.portrait ? 'is-portrait' : ''} title="Проверка плеера ВК" src={preview.player}
              allow="encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin" allowFullScreen />}
            <label className="trip-field">Название<input required minLength={2} maxLength={180} value={draft.title} onChange={e => change({ title: e.target.value })} /></label>
            <div className="video-pair">
              <label className="trip-field">Формат<select value={draft.portrait ? 'clip' : 'wide'} onChange={e => change({ portrait: e.target.value === 'clip' })}>
                <option value="clip">Вертикальный 9∶16</option><option value="wide">Горизонтальный 16∶9</option></select></label>
              <label className="trip-field">Длительность в секундах<input type="number" placeholder="Необязательно" min="1" max="86400" value={draft.duration ?? ''}
                onChange={e => change({ duration: Number(e.target.value) || null })} /></label>
              <label className="trip-field">Достопримечательность<select value={draft.attraction_id ?? ''} onChange={e => change({ attraction_id: Number(e.target.value) || null, region_id: null })}>
                <option value="">Без привязки к месту</option>
                {!!draft.attraction_id && !place && <option value={draft.attraction_id}>В архиве · {selected?.place?.name}</option>}
                {data.places.map(p => <option key={p.id} value={p.id}>{p.name} · {p.region.name}</option>)}</select></label>
              <label className="trip-field">Район или город<select value={draft.region_id ?? ''} onChange={e => change({ region_id: Number(e.target.value) || null })}>
                <option value="">{place ? 'По месту · ' + place.region.name : 'Вся республика'}</option>
                {data.regions.filter(r => !place || r.id === place.region_id || r.id === place.region.parent_id)
                  .map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
            </div>
            <label className="trip-field">Обложка с компьютера<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void run(async () => change({ cover: await uploadPlacePhoto(file) }))
            }} /></label>
            <small>JPEG, PNG или WebP до 10 МБ. Без обложки используем фото места, если оно есть.</small>
            {photo && <div className="video-actions"><img className="video-thumb" src={resolvePhotoUrl(photo)} alt="Обложка ролика" />
              {draft.cover && <button type="button" onClick={() => change({ cover: null })}>Убрать обложку</button>}</div>}
            <div className="video-pair">
              <label className="trip-field">Порядок · меньшие числа первыми<input type="number" min="0" max="99999" required value={draft.position}
                onChange={e => change({ position: Number(e.target.value) })} /></label>
              <label className="trip-field">Статус<select value={draft.published ? 'live' : 'draft'} onChange={e => change({ published: e.target.value === 'live' })}>
                <option value="draft">Черновик</option><option value="live">Опубликован</option></select></label>
            </div>
            <label><input type="checkbox" checked={draft.featured} onChange={e => change({ featured: e.target.checked })} /> Показывать на главной после публикации</label>
            <label><input type="checkbox" checked={draft.preview} onChange={e => change({ preview: e.target.checked })} /> Загружать превью ВК при наведении</label>
            <small>Проигрывание превью зависит от настроек ВК и браузера.</small>
            <div className="video-actions">
              <button type="submit" className="button-primary" disabled={busy}><Check size={17} />{draft.published ? 'Сохранить и опубликовать' : 'Сохранить черновик'}</button>
              {id && <button type="button" onClick={remove}><Trash2 size={16} />Удалить</button>}
            </div>
            {error && <p role="alert">{error}</p>}
            <div role="status">{busy ? 'Обрабатываем…' : notice || (dirty ? 'Есть несохранённые изменения' : '')}</div>
          </form>
        </div>}
    </div>
  </main>
}
