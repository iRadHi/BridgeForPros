import { useEffect, useRef, type ReactNode } from 'react'
import Icon from './Icon'

/** Centered dialog on desktop, bottom sheet on phones. */
export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  // Close on a backdrop click only if the press also started on the backdrop – otherwise selecting
  // text inside the dialog and releasing the mouse outside it would close it and lose the typing.
  const downOnBackdrop = useRef(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose()
        downOnBackdrop.current = false
      }}
    >
      <div className="sheet card" role="dialog" aria-modal="true">
        <div className="sheet-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" aria-label="סגור" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
