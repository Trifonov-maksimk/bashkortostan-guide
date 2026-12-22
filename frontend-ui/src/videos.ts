import type { Region } from './tourismApi'

export const feedUrl = '/community?tab=videos'
export const vkGroup = 'https://vk.ru/sledinakarte'

export type VideoDraft = {
  title: string; source: string; cover: string | null; portrait: boolean; preview: boolean
  published: boolean; featured: boolean; position: number; duration: number | null
  attraction_id: number | null; region_id: number | null
}
export type Player = { player: string; original: string }
export type Video = Omit<VideoDraft,'source'> & Player & {
  id: number; region: Region | null
  place: { id: number; slug: string; name: string; image_url: string | null; latitude: number | null
    longitude: number | null; active: boolean; routable: boolean } | null
}

export function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = String(Math.floor(seconds / 60) % 60)
  return (hours ? hours + ':' + minutes.padStart(2,'0') : minutes) + ':' + String(seconds % 60).padStart(2,'0')
}

export function filterVideos(items: Video[], region: number, search: string) {
  const q = search.trim().toLocaleLowerCase('ru')
  return items.filter(v => (!region || v.region?.id === region || v.region?.parent_id === region) &&
    [v.title, v.place?.name, v.region?.name].some(value => value?.toLocaleLowerCase('ru').includes(q)))
}

export function videoDraft(item?: Video): VideoDraft {
  return {
    title: item?.title ?? '', source: item?.player ?? '', cover: item?.cover ?? null,
    portrait: item?.portrait ?? true, featured: item?.featured ?? false, preview: item?.preview ?? false,
    position: item?.position ?? 0, duration: item?.duration ?? null, published: item?.published ?? false,
    attraction_id: item?.attraction_id ?? null, region_id: item?.region_id ?? null,
  }
}
