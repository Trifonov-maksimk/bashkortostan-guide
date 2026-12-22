import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Images, X } from 'lucide-react'
import { resolvePhotoUrl } from './tourismApi'
import { galleryLinks, galleryLimit, type PhotoDraft } from './photoDraft'

const types = ['image/jpeg', 'image/png', 'image/webp']

function validateFiles(files: File[]) {
  const bad = files.find(file => !types.includes(file.type) || !file.size || file.size > 10 * 1024 * 1024)
  return bad ? `«${bad.name}». Выберите непустой файл JPEG, PNG или WebP до 10 МБ.` : ''
}

export function ReviewPhotos({ photos, diary }: { photos?: string[] | null, diary?: boolean }) {
  if (!photos?.length) return null
  return <div className="review-photos">
    {photos.map((photo, index) => <a key={photo} href={resolvePhotoUrl(photo)} target="_blank" rel="noreferrer">
      <img src={resolvePhotoUrl(photo)} loading="lazy" alt={`${diary ? 'Фото из дневника' : 'Фото к отзыву'} ${index + 1}`} />
    </a>)}
  </div>
}

type ReviewDraft = (File | string)[]

export function ReviewPhotoPicker({ photos, change, busy, diary }: {
  photos: ReviewDraft, change: (next: ReviewDraft) => void, busy: boolean, diary?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  function select(element: HTMLInputElement) {
    const files = Array.from(element.files ?? [])
    element.value = ''
    const problem = files.length + photos.length > 4 ? 'Можно добавить до 4 фотографий.' : validateFiles(files)
    setError(problem)
    if (!problem) change([...photos, ...files])
  }
  return <fieldset className="review-picker" disabled={busy}>
    <legend>Фотографии с места · {photos.length} из 4</legend>
    {!!photos.length && <div className="photo-previews">
      {photos.map((item, index) => <Preview key={index} source={item} label={`${diary ? 'Дневник' : 'Отзыв'} ${index + 1}`} remove={() => {
        setError('')
        change(photos.filter((_, i) => i !== index))
      }} />)}
    </div>}
    <input hidden multiple ref={input} type="file" aria-label={diary ? 'Фотографии в дневник' : 'Фотографии к отзыву'} accept={types.join(',')} onChange={e => select(e.currentTarget)} />
    <button type="button" className="photo-pick" disabled={photos.length >= 4} onClick={() => input.current?.click()}>
      <ImagePlus size={18} />Прикрепить фото
    </button>
    <span>JPEG, PNG или WebP до 10 МБ и 30 Мп каждый. {diary ? 'Фотографии видны только вам.' : 'Фото появятся вместе с отзывом после проверки.'}</span>
    {error && <div role="alert" className="community-error">{error}</div>}
  </fieldset>
}

function Preview({ source, label, remove }: { source: File | string, label: string, remove: () => void }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const element = image.current
    if (!element) return
    if (typeof source === 'string') {
      if (/^(https?:\/\/|\/(?:places|media)\/|\/toratau-hero\.png$)/.test(source)) element.src = resolvePhotoUrl(source)
      else element.removeAttribute('src')
      return
    }
    const url = URL.createObjectURL(source)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [source])
  return <div className="photo-preview">
    <img ref={image} alt={label} referrerPolicy="no-referrer" />
    <button type="button" aria-label={`Убрать фото · ${label}`} title="Убрать фото" onClick={remove}><X size={16} /></button>
  </div>
}

type Props = { draft: PhotoDraft, change: (patch: Partial<PhotoDraft>) => void }

export function PhotoEditor({ draft, change }: Props) {
  const coverInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const cover = draft.coverFile || draft.image_url.trim()
  const urls = galleryLinks(draft.photos)
  const gallery = [...urls, ...draft.galleryFiles]

  function select(input: HTMLInputElement, multiple: boolean) {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!files.length) return
    if (multiple && gallery.length + files.length > galleryLimit) {
      setError('В галерее может быть до 8 фотографий вместе со ссылками.')
      return
    }
    const problem = validateFiles(files)
    setError(problem)
    if (problem) return
    change(multiple ? { galleryFiles: [...draft.galleryFiles, ...files] } : { coverFile: files[0] })
  }

  function remove(index: number) {
    setError('')
    if (index < urls.length) change({ photos: urls.filter((_, i) => i !== index).join('\n') })
    else change({ galleryFiles: draft.galleryFiles.filter((_, i) => i !== index - urls.length) })
  }

  return <section className="photo-editor admin-form-wide" aria-label="Фотографии места">
    <div className="photo-editor-top">
      <strong>Фотографии места</strong>
      <span>JPEG, PNG или WebP · до 10 МБ и 30 Мп каждая</span>
    </div>
    <div className="photo-editor-grid">
      <div>
        <strong>Обложка</strong>
        {cover && <Preview source={cover} label="Обложка" remove={() => {
          setError('')
          change(draft.coverFile ? { coverFile: null } : { image_url: '' })
        }} />}
        <input hidden ref={coverInput} type="file" aria-label="Файл обложки" accept={types.join(',')} onChange={e => select(e.currentTarget, false)} />
        <button className="photo-pick" type="button" onClick={() => coverInput.current?.click()}>
          <ImagePlus size={18} />{cover ? 'Заменить обложку' : 'Выбрать обложку'}
        </button>
      </div>
      <div>
        <strong>Галерея · {gallery.length} из {galleryLimit}</strong>
        {!!gallery.length && <div className="photo-previews">
          {gallery.map((photo, i) => <Preview key={i} source={photo} label={`Галерея ${i + 1}`} remove={() => remove(i)} />)}
        </div>}
        <input hidden multiple ref={galleryInput} type="file" aria-label="Файлы галереи" accept={types.join(',')} onChange={e => select(e.currentTarget, true)} />
        <button className="photo-pick" type="button" disabled={gallery.length >= galleryLimit} onClick={() => galleryInput.current?.click()}>
          <Images size={18} />Добавить в галерею
        </button>
        <span>Можно выбрать несколько файлов. Если обложка не задана, её заменит первое фото галереи.</span>
      </div>
    </div>
    <details>
      <summary>Добавить или изменить ссылки на фото</summary>
      <label>Обложка · URL или путь каталога
        <input disabled={!!draft.coverFile} maxLength={500} value={draft.image_url} onChange={e => change({ image_url: e.target.value })} placeholder="https://…" />
      </label>
      <label>Галерея · по одной ссылке в строке
        <textarea rows={3} value={draft.photos} onChange={e => { setError(''); change({ photos: e.target.value }) }} placeholder="https://…" />
      </label>
    </details>
    {(error || gallery.length > galleryLimit) && <div className="admin-error" role="alert">{error || 'В галерее может быть до 8 фото.'}</div>}
    {(draft.coverFile || !!draft.galleryFiles.length) && <span role="status">Файлы загрузятся при сохранении карточки.</span>}
  </section>
}
