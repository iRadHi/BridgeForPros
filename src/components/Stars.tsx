import { useEffect, useRef, useState } from 'react'
import type { scoreOf } from '../lib/api'
import { Snd } from '../lib/sound'

const STAR = import.meta.env.BASE_URL + 'star.png'
const EMPTY = import.meta.env.BASE_URL + 'star_empty.png'
const STEP = 300 // ms between stars popping in

/**
 * 5-star rating in half steps (star art from the Lenny numbers game).
 * Shows "דורגו x/y" until every question is graded.
 * celebrate: when the rating is completed or changes in front of the player, the stars pop in one by one
 * with a rising chime and a little fanfare (not on page load).
 */
export default function Stars({
  score,
  label,
  big,
  celebrate,
  silent,
}: {
  score: ReturnType<typeof scoreOf>
  label?: string
  big?: boolean
  celebrate?: boolean
  /** Animate without sound (e.g. the homework total, which completes together with a SET). */
  silent?: boolean
}) {
  const key = score.complete ? String(score.stars) : 'pending'
  const prev = useRef<string | null>(null)
  const [run, setRun] = useState(0)

  useEffect(() => {
    if (celebrate && prev.current !== null && prev.current !== key && score.complete) {
      setRun((r) => r + 1)
      prev.current = key
      if (silent) return
      const lit = Math.ceil(score.stars)
      const timers = Array.from({ length: lit }, (_, i) => window.setTimeout(() => Snd.star(i), 250 + i * STEP))
      timers.push(window.setTimeout(() => (score.stars >= 4 ? Snd.win() : Snd.soft()), 250 + lit * STEP + 120))
      return () => timers.forEach(clearTimeout)
    }
    prev.current = key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!score.total) return null
  if (!score.complete)
    return (
      <span className="stars-pending muted small">
        {label && `${label}: `}
        דורגו {score.graded}/{score.total}
      </span>
    )

  return (
    <span
      key={run}
      className={big ? 'stars big' : 'stars'}
      title={`${score.points}/${score.total} נקודות`}
      aria-label={`${score.stars} מתוך 5 כוכבים`}
    >
      {label && <span className="stars-label">{label}</span>}
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = score.stars >= i ? 'full' : score.stars >= i - 0.5 ? 'half' : 'empty'
        return (
          <span
            key={i}
            className={run && fill !== 'empty' ? 'star pop' : 'star'}
            style={run ? { animationDelay: `${250 + (i - 1) * STEP}ms` } : undefined}
          >
            <img src={EMPTY} alt="" />
            {fill !== 'empty' && <img className={fill === 'half' ? 'fill half' : 'fill'} src={STAR} alt="" />}
          </span>
        )
      })}
      <span className="stars-num">{score.stars}</span>
    </span>
  )
}
