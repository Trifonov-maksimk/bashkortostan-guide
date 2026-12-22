import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Coffee, X } from 'lucide-react'
import type { Hit } from './facilities'
import type { Directions, Point } from './trips'
import './facilities.css'

const Explorer = lazy(() => import('./FacilityExplorer'))
type Props = { route?: Directions; origin?: Point; onAdd?: (hit: Hit) => void; full?: boolean; existing?: Point[] }

function Modal({ close, onAdd, ...props }: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const modal = ref.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  return createPortal(<dialog ref={ref} className="facility-modal" onCancel={close} aria-label="Инфраструктура">
    <div className="facility-head"><h2>{props.route ? 'По пути' : props.origin ? 'Рядом с точкой' : 'Инфраструктура'}</h2>
      <button aria-label="Закрыть карту" onClick={close}><X size={21} /></button></div>
    <Suspense fallback={<p>Открываем карту…</p>}>
      <Explorer {...props} onAdd={onAdd ? hit => { onAdd(hit); close() } : undefined} />
    </Suspense>
  </dialog>, document.body)
}

export function FacilityPicker(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="inline-link facility-open" onClick={() => setOpen(true)}>
      <Coffee size={17} />{props.route ? 'Инфраструктура по пути' : props.origin ? 'Инфраструктура рядом' : 'Найти инфраструктуру'}
    </button>
    {open && <Modal {...props} close={() => setOpen(false)} />}
  </>
}
