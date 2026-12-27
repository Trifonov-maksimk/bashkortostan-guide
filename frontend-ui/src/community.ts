import { TOURISM_API } from './tourismApi'
import { travelRequest, type Visit } from './traveler'

export type Author = { slug: string; name: string; about: string }
export type Story = { id: number; author: Author; body: string; created_at: string; place: string; slug: string | null }
export type Account = { profile: (Author & { public: boolean }) | null; following: Author[]; stories: (Story & { visit_id: number; hidden: boolean })[] }
export type Community = { me: Account | null; stories: Story[]; profile?: Author; people: Author[]; visits: Visit[] }

export async function community<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(TOURISM_API + '/community' + path, {
    method, signal, credentials: 'include', cache: 'no-store',
    headers: data ? { 'Content-Type': 'application/json' } : undefined,
    body: JSON.stringify(data),
  })
  if (res.status === 401 && path === '/me' && method === 'GET') return null as T
  if (!res.ok) {
    const error = await res.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail :
      res.status === 401 ? 'Войдите в аккаунт повторно.' : 'Не удалось выполнить запрос. Проверьте данные и подключение.')
  }
  return res.status === 204 ? undefined as T : res.json()
}

export async function loadCommunity(tab: string, slug: string | undefined, offset: number, signal: AbortSignal) {
  const read = <T,>(path: string) => community<T>(path, 'GET', undefined, signal)
  const me = await read<Account | null>('/me')
  const result: Community = { me, stories: [], people: [], visits: [] }
  const page = '?offset=' + offset
  if (slug) Object.assign(result, await read<Pick<Community, 'profile' | 'stories'>>('/profiles/' + slug + page))
  else if (tab === 'people') result.people = await read<Author[]>('/profiles')
  else if (tab === 'me') {
    if (me) result.visits = (await travelRequest<Visit[]>('/visits', { signal })).filter(v => v.slug)
  } else if (tab === 'feed') {
    if (me) result.stories = await read<Story[]>('/feed' + page)
  } else result.stories = await read<Story[]>('/stories' + page)
  return result
}
