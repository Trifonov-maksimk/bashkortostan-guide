import { useEffect, useState } from 'react'
import { TOURISM_API } from './tourismApi'

export function useCalendar<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetch(TOURISM_API + path, { signal, credentials: 'include' }).then(async response => {
      if ([401, 403].includes(response.status)) throw new Error('Войдите как администратор, чтобы редактировать афишу.')
      if (response.status === 404) throw new Error('Событие не найдено или снято с публикации.')
      if (!response.ok) throw new Error('Не удалось загрузить афишу.')
      const result = await response.json()
      if (!signal.aborted) setData(result)
    }).catch(e => {
      if (!signal.aborted) setError(e instanceof TypeError ? 'Нет связи с афишей.' : e.message)
    })
    return () => controller.abort()
  }, [path])
  return { data, error }
}
