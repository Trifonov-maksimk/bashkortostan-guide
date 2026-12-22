import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { SmartResults, type Suggestions } from './SmartResults'
import { smartApi } from './smart'

type Turn = {
  question: string
  answer: string
  trip?: Suggestions | null
  sources: { name: string; slug: string }[]
}

const examples = ['Маршрут из Уфы на природу на 8 часов', 'Расскажи о Торатау', 'Какие музеи посмотреть?']

export function AssistantChat() {
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const lastReply = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    lastReply.current?.scrollIntoView({ block: 'nearest' })
  }, [turns])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = question.trim()
    if (!text || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError('')
    try {
      const previous = turns.at(-1)
      const response = await fetch(smartApi + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: text,
          previous_question: previous?.question,
          previous_answer: previous?.answer.slice(0, 1800),
        }),
        signal: controller.signal,
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(typeof data?.detail === 'string' ? data.detail : 'Помощник сейчас недоступен. Попробуйте ещё раз.')
      }
      const data: Omit<Turn, 'question'> = await response.json()
      setTurns((history) => [...history, { question: text, ...data }])
      setQuestion('')
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error && !(cause instanceof TypeError)
          ? cause.message : 'Не удалось связаться с помощником. Попробуйте ещё раз.')
      }
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return <>
    {turns.length === 0 && <div className="ai-suggestions">
      {examples.map((example) => <button type="button" disabled={pending} key={example} onClick={() => {
        setQuestion(example)
        input.current?.focus()
      }}>{example}</button>)}
    </div>}
    <div className="assistant-conversation" role="log" aria-label="Диалог с БашГидом">
      {turns.map((turn, index) => <div key={index} ref={index === turns.length - 1 ? lastReply : undefined}>
        <strong>{turn.question}</strong>
        <p className="assistant-answer">{turn.answer}</p>
        {turn.trip && <SmartResults trip={turn.trip} />}
        {turn.sources.length > 0 && <details>
          <summary>Карточки из каталога</summary>
          <div className="assistant-results">{turn.sources.map((source) =>
            <a className="assistant-result" href={'/places/' + encodeURIComponent(source.slug)} key={source.slug}>
              {source.name}<ArrowUpRight size={16} aria-hidden="true" />
            </a>)}</div>
        </details>}
      </div>)}
    </div>
    <a className="assistant-catalog-link" href="/discover">Подобрать путешествие по параметрам ↗</a>
    <form className="assistant-form" onSubmit={submit}>
      <label htmlFor="assistant-question">Ваш вопрос</label>
      <input id="assistant-question" ref={input} value={question} maxLength={800} readOnly={pending}
        placeholder="Куда поехать на выходных?" onChange={(event) => setQuestion(event.target.value)} />
      <button className="button-primary" disabled={pending || !question.trim()}>
        {pending ? 'Готовлю ответ…' : 'Спросить'} <ArrowRight size={17} />
      </button>
      {pending && <p role="status">БашГид изучает карточки мест…</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  </>
}
