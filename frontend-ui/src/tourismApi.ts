export const TOURISM_API = import.meta.env.DEV
  ? '/tourism-api'
  : import.meta.env.VITE_TOURISM_API_URL ?? ''

export const USER_API = import.meta.env.DEV
  ? ''
  : import.meta.env.VITE_USER_API_URL ?? ''

export type Category = {
  id: number
  name: string
  slug: string
  description?: string | null
}

export type Region = {
  id: number
  name: string
  region_type?: string
  map_key?: string | null
  parent_id?: number | null
  description?: string | null
}

export type PhotoCredit = {
  caption?: string | null
  url: string
  author: string
  license: string
  source: string
  license_url: string
}

export type Access = 'yes' | 'no' | 'limited'
export type VisitInfo = {
  children?: Access | null
  pets?: Access | null
  mobility?: Access | null
  difficulty?: 'easy' | 'moderate' | 'hard' | null
  equipment?: string | null
  restrictions?: string | null
  signal?: string | null
  source?: string | null
  checked?: string | null
  closed_months?: number[]
  closed_days?: number[]
}

export type Attraction = {
  visit_info?: VisitInfo | null
  id: number
  name: string
  slug: string
  short_description: string
  description?: string | null
  category_id: number
  region_id: number
  address?: string | null
  latitude?: number | null
  longitude?: number | null
  parking_latitude?: number | null
  parking_longitude?: number | null
  trailhead_latitude?: number | null
  trailhead_longitude?: number | null
  photos?: string[] | null
  facts?: string[] | null
  is_active?: boolean
  image_url?: string | null
  coordinate_source?: string | null
  coordinate_note?: string | null
  location_source?: string | null
  photo_credit?: PhotoCredit | null
  gallery_credits?: PhotoCredit[]
  opening_hours?: string | null
  ticket_price?: string | null
  phone?: string | null
  website_url?: string | null
  social_links?: string[] | null
  public_transport?: string | null
  parking_info?: string | null
  access_info?: string | null
  duration_minutes?: number | null
  best_season?: string | null
  category: Category
  region: Region
}

export type PublicReview = {
  photos?: string[]
  id: number
  content: string
  rating: number | null
  created_at: string
}

export type AttractionReviewSummary = {
  total: number
  average_rating: number | null
  rating_count: number
  reviews: PublicReview[]
}

export type TouristRouteStop = {
  id: number
  position: number
  notes: string | null
  travel_minutes_from_previous: number | null
  visit_minutes?: number | null
  attraction: Attraction
}

export type TouristRoute = {
  id: number
  travel_mode: 'auto' | 'pedestrian'
  name: string
  slug: string
  description: string
  duration_hours: number | null
  difficulty: string
  start_point: string | null
  end_point: string | null
  stops: TouristRouteStop[]
}

export type AttractionQuery = {
  query?: string
  season?: string
  sort?: string
  categoryId?: number | null
  regionId?: number | null
  limit?: number
  offset?: number
  signal?: AbortSignal
}

export type AttractionInput = Omit<Attraction, 'id' | 'category' | 'region' | 'slug'> & {
  slug?: string | null
}

export type CommunitySubmission = {
  id: number
  kind: 'comment' | 'place_suggestion'
  status: 'pending' | 'approved' | 'rejected'
  user_id: number
  attraction_id: number | null
  name: string | null
  content: string
  rating: number | null
  category_id: number | null
  region_id: number | null
  latitude: number | null
  longitude: number | null
  photos?: string[] | null
  extra_info?: string | null
  admin_note: string | null
  created_at: string
  attraction: Attraction | null
}

export type AdminManagedUser = {
  id: number
  username: string
  email: string | null
  display_name: string | null
  is_admin: boolean
  email_verified: boolean
  created_at: string
}

export async function sendJson<T>(path: string, method: 'POST' | 'PATCH', body: unknown): Promise<T> {
  const response = await fetch(TOURISM_API + path, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    if (response.status === 401) throw new Error('Требуется войти в аккаунт')
    if (response.status === 403) throw new Error('Нет прав администратора')
    throw new Error(await errorMessage(response))
  }
  return response.json() as Promise<T>
}

export async function createAdminAttraction(payload: AttractionInput): Promise<Attraction> {
  return sendJson<Attraction>('/admin/attractions', 'POST', payload)
}

export async function uploadPlacePhoto(file: File): Promise<string> {
  const response = await fetch(TOURISM_API + '/admin/photos', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': file.type },
    body: file,
  })
  if (!response.ok) throw new Error(await errorMessage(response))
  const { url } = await response.json() as { url: string }
  return url
}

export async function updateAdminAttraction(id: number, payload: AttractionInput): Promise<Attraction> {
  return sendJson<Attraction>(`/admin/attractions/${id}`, 'PATCH', payload)
}

export async function fetchAdminAttractions(): Promise<Attraction[]> {
  const attractions: Attraction[] = []
  const pageSize = 100
  for (let offset = 0; ; offset += pageSize) {
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) })
    const response = await fetch(`${TOURISM_API}/admin/attractions?${params}`, {
      credentials: 'include',
    })
    const page = await readJson<Attraction[]>(response)
    attractions.push(...page)
    if (page.length < pageSize) return attractions
  }
}

export async function fetchAdminSubmissions(
  kind: 'comment' | 'place_suggestion',
): Promise<CommunitySubmission[]> {
  const items: CommunitySubmission[] = []
  for (let offset = 0; ; offset += 100) {
    const params = new URLSearchParams({ kind, status: kind === 'comment' ? 'all' : 'pending', offset: String(offset), limit: '100' })
    const response = await fetch(`${TOURISM_API}/admin/submissions?${params}`, { credentials: 'include' })
    const page = await readJson<CommunitySubmission[]>(response)
    items.push(...page)
    if (page.length < 100) return items
  }
}

export async function fetchMySubmissions(): Promise<CommunitySubmission[]> {
  const response = await fetch(`${TOURISM_API}/submissions/mine`, { credentials: 'include' })
  return readJson<CommunitySubmission[]>(response)
}

export async function moderateSubmission(
  id: number,
  status: 'approved' | 'rejected',
  adminNote?: string,
): Promise<CommunitySubmission> {
  return sendJson<CommunitySubmission>(`/admin/submissions/${id}`, 'PATCH', {
    status,
    admin_note: adminNote?.trim() || null,
  })
}

export async function fetchAdminUsers(): Promise<AdminManagedUser[]> {
  const allUsers: AdminManagedUser[] = []
  const pageSize = 200
  for (let offset = 0; ; offset += pageSize) {
    const response = await fetch(`${USER_API}/admin/users?limit=${pageSize}&offset=${offset}`, { credentials: 'include' })
    if (!response.ok) {
      if (response.status === 401) throw new Error('Требуется войти в аккаунт')
      if (response.status === 403) throw new Error('Нет прав администратора')
      throw new Error('Не удалось загрузить список пользователей')
    }
    const page = await response.json() as AdminManagedUser[]
    allUsers.push(...page)
    if (page.length < pageSize) break
  }
  return allUsers
}

export async function fetchAdminUser(userId: number): Promise<AdminManagedUser> {
  const response = await fetch(`${USER_API}/admin/users/${userId}`, { credentials: 'include' })
  if (!response.ok) {
    if (response.status === 401) throw new Error('Требуется войти в аккаунт')
    if (response.status === 404) throw new Error('Пользователь не найден')
    if (response.status === 403) throw new Error('Нет прав администратора')
    throw new Error('Не удалось загрузить профиль пользователя')
  }
  return response.json() as Promise<AdminManagedUser>
}

export async function fetchAdminUserComments(userId: number): Promise<CommunitySubmission[]> {
  const allComments: CommunitySubmission[] = []
  const pageSize = 200
  for (let offset = 0; ; offset += pageSize) {
    const params = new URLSearchParams({ kind: 'comment', status: 'all', limit: String(pageSize), offset: String(offset) })
    const response = await fetch(`${TOURISM_API}/admin/submissions/by-user/${userId}?${params}`, { credentials: 'include' })
    if (!response.ok) {
      if (response.status === 401) throw new Error('Требуется войти в аккаунт')
      if (response.status === 403) throw new Error('Нет прав администратора')
      throw new Error('Не удалось загрузить комментарии участника')
    }
    const page = await response.json() as CommunitySubmission[]
    allComments.push(...page)
    if (page.length < pageSize) break
  }
  return allComments
}

export async function updateAdminRole(userId: number, isAdmin: boolean): Promise<AdminManagedUser> {
  const response = await fetch(`${USER_API}/admin/users/${userId}/role`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_admin: isAdmin }),
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(payload?.detail || 'Не удалось изменить права пользователя')
  }
  return response.json() as Promise<AdminManagedUser>
}

export async function changePassword(payload: {
  current_password: string
  new_password: string
}): Promise<{ message: string }> {
  const response = await fetch(`${USER_API}/auth/change-password`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { detail?: string | Array<{ msg?: string }> } | null
    const detail = Array.isArray(result?.detail)
      ? result.detail.map((item) => item.msg).filter(Boolean).join('. ')
      : result?.detail
    throw new Error(detail || 'Не удалось изменить пароль')
  }
  return response.json() as Promise<{ message: string }>
}

export async function saveReview(
  attractionId: number, previous: CommunitySubmission | null, content: string, rating: number,
  photos: (File | string)[],
): Promise<CommunitySubmission> {
  const path = '/submissions/comments' + (previous ? '/' + previous.id : '')
  const method = previous ? 'PATCH' : 'POST'
  const fields = previous ? { content, rating } : { attraction_id: attractionId, content, rating }
  if (!photos.length && !previous?.photos?.length) return sendJson<CommunitySubmission>(path, method, fields)

  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, String(value))
  for (const photo of photos) body.append(typeof photo === 'string' ? 'keep' : 'files', photo)
  const response = await fetch(TOURISM_API + path + '/with-photos', { method, credentials: 'include', body })
  if (response.status === 401) throw new Error('Требуется войти в аккаунт')
  if (!response.ok) throw new Error(await errorMessage(response))
  return readJson<CommunitySubmission>(response)
}

export async function fetchAttractionReviews(attractionId: number, signal?: AbortSignal, offset = 0): Promise<AttractionReviewSummary> {
  const response = await fetch(`${TOURISM_API}/attractions/${attractionId}/reviews?limit=10&offset=${offset}`, { signal })
  return readJson<AttractionReviewSummary>(response)
}

export async function fetchMyAttractionReview(attractionId: number): Promise<CommunitySubmission | null> {
  const response = await fetch(`${TOURISM_API}/submissions/comments/mine/${attractionId}`, { credentials: 'include' })
  if (response.status === 401) return null
  return readJson<CommunitySubmission | null>(response)
}

export async function deleteMyReview(id: number): Promise<void> {
  const response = await fetch(`${TOURISM_API}/submissions/comments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: string } | null
    throw new Error(payload?.detail || 'Не удалось удалить отзыв')
  }
}

export async function submitPlaceSuggestion(payload: {
  name: string
  content: string
  category_id: number
  region_id: number
  photos: string[]
  extra_info: string
  latitude: number
  longitude: number
}): Promise<CommunitySubmission> {
  return sendJson<CommunitySubmission>('/submissions/places', 'POST', payload)
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(response.status === 404 ? 'not-found' : 'request-failed')
  }
  return response.json() as Promise<T>
}

export async function fetchCategories(signal?: AbortSignal): Promise<Category[]> {
  const response = await fetch(TOURISM_API + '/categories', { signal })
  return readJson<Category[]>(response)
}

export async function fetchRegions(signal?: AbortSignal): Promise<Region[]> {
  const response = await fetch(TOURISM_API + '/regions', { signal })
  return readJson<Region[]>(response)
}

export async function fetchAttractions({
  query,
  season,
  sort,
  categoryId,
  regionId,
  limit = 20,
  offset = 0,
  signal,
}: AttractionQuery = {}): Promise<Attraction[]> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  })
  if (season) params.set("season", season)
  if (sort) params.set("sort", sort)
  if (query?.trim()) params.set('q', query.trim())
  if (categoryId != null) params.set('category_id', String(categoryId))
  if (regionId != null) params.set('region_id', String(regionId))

  const response = await fetch(TOURISM_API + '/attractions?' + params.toString(), { signal })
  return readJson<Attraction[]>(response)
}

export async function fetchRoutes(signal?: AbortSignal): Promise<TouristRoute[]> {
  const response = await fetch(TOURISM_API + '/routes', { signal })
  return readJson<TouristRoute[]>(response)
}

export async function fetchAttractionBySlug(
  slug: string,
  signal?: AbortSignal,
): Promise<Attraction> {
  const response = await fetch(
    TOURISM_API + '/attractions/by-slug/' + encodeURIComponent(slug),
    { signal },
  )
  return readJson<Attraction>(response)
}

export function getName(value: { name: string } | string | null | undefined): string {
  return typeof value === 'string' ? value : value?.name ?? ''
}

export function getAttractionImage(attraction: Pick<Attraction, 'image_url'>) {
  return attraction.image_url ? resolvePhotoUrl(attraction.image_url) : null
}

export function resolvePhotoUrl(url: string) {
  return /^\/media\/(places|reviews|diary)\//.test(url) ? TOURISM_API.replace(/\/$/, '') + url : url
}

export async function fetchAllPlaces(signal: AbortSignal) {
  const places: Attraction[] = []
  while (true) {
    const page = await fetchAttractions({ limit: 100, offset: places.length, signal })
    places.push(...page)
    if (page.length < 100) return places
  }
}

export async function setArchived(id: number, archived: boolean) {
  const path = '/admin/attractions/' + id + (archived ? '' : '/restore')
  const response = await fetch(TOURISM_API + path, {
    method: archived ? 'DELETE' : 'POST', credentials: 'include',
  })
  if (!response.ok) throw new Error(await errorMessage(response))
}

async function errorMessage(response: Response) {
  const data = await response.json().catch(() => null)
  if (typeof data?.detail === 'string') return data.detail
  if (response.status === 422) return 'Проверьте заполнение полей, длину текста и формат ссылок.'
  return 'Не удалось выполнить запрос. Попробуйте ещё раз.'
}
