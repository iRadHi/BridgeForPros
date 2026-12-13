import { daysBetween, todayStr } from '../lib/api'

const weekday = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']

/** Daily challenge days: one box per day in the range. Clickable for the player, read-only for the coach. */
export default function DayStrip(p: {
  start: string
  end: string
  marked: Set<string>
  target: number
  onToggle?: (day: string) => void
  disabled?: boolean
}) {
  const today = todayStr()
  const count = p.marked.size
  return (
    <div className="day-strip-wrap">
      <div className="day-strip">
        {daysBetween(p.start, p.end).map((d) => {
          const date = new Date(d + 'T00:00:00Z')
          const on = p.marked.has(d)
          const future = d > today
          return (
            <button
              key={d}
              type="button"
              className={['day', on && 'on', d === today && 'today', !p.onToggle && 'ro'].filter(Boolean).join(' ')}
              disabled={!p.onToggle || future || p.disabled}
              aria-pressed={on}
              title={future && p.onToggle ? 'עוד לא הגיע' : undefined}
              onClick={() => p.onToggle?.(d)}
            >
              <span>{weekday[date.getUTCDay()]}</span>
              <small>
                {date.getUTCDate()}.{date.getUTCMonth() + 1}
              </small>
            </button>
          )
        })}
      </div>
      <div className={count >= p.target ? 'day-count ok' : 'day-count'}>
        {count} מתוך {p.target}
        {count < p.target ? <span className="muted small"> · עוד {p.target - count}</span> : ' ✓'}
      </div>
    </div>
  )
}
