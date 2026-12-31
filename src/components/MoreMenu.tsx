/** Navigation links that don't fit in the bottom bar of phones: there they open from a "more" button, elsewhere they stay in the row. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import Icon from './Icon'

export default function MoreMenu({ paths, children }: { paths: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div className="nav-more" ref={box}>
      <button
        type="button"
        className={open || paths.includes(pathname) ? 'more-btn active' : 'more-btn'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
        עוד
      </button>
      <div className={open ? 'nav-rest open' : 'nav-rest'} onClick={() => setOpen(false)}>
        {children}
      </div>
    </div>
  )
}
