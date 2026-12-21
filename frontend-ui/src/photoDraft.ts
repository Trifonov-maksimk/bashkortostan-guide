import { uploadPlacePhoto } from './tourismApi'

export type PhotoDraft = {
  image_url: string
  photos: string
  coverFile: File | null
  galleryFiles: File[]
}

export const emptyPhotos: PhotoDraft = { image_url: '', photos: '', coverFile: null, galleryFiles: [] }
export const galleryLimit = 8

export function galleryLinks(text: string) {
  return text.split('\n').map(line => line.trim()).filter(Boolean)
}

export async function savePhotos(draft: PhotoDraft, progress: (message: string) => void) {
  const photos = galleryLinks(draft.photos)
  if (photos.length + draft.galleryFiles.length > galleryLimit) throw new Error('В галерее может быть до 8 фотографий.')
  const total = Number(Boolean(draft.coverFile)) + draft.galleryFiles.length
  let uploaded = 0
  const upload = async (file: File) => {
    progress(`Загрузка фото ${++uploaded} из ${total}…`)
    try {
      return await uploadPlacePhoto(file)
    } catch (error) {
      const reason = error instanceof TypeError ? 'Проверьте соединение и повторите попытку.'
        : error instanceof Error ? error.message : 'Не удалось загрузить фото.'
      throw new Error(`«${file.name}». ${reason}`, { cause: error })
    }
  }
  const cover = draft.coverFile ? await upload(draft.coverFile) : draft.image_url.trim()
  for (const file of draft.galleryFiles) photos.push(await upload(file))
  progress('')
  return { image_url: cover || null, photos: [...new Set(photos)] }
}
