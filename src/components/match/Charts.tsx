/** Match statistics drawn in SVG: blue = gained, orange-red = lost (told apart by colour-blind eyes, on the dark panels), values always written too. */
import { useEffect, useId, useRef, useState } from 'react'

export const GAIN = '#5b9dff'
export const LOSS = '#f0705a'
const INK = '#9aa1a9'
const GRID = '#2a2f34'

export const signed = (n: number, digits = 1) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(digits)

/** A number that counts up when it appears. */
export function CountUp({ to, digits = 0, sign, suffix = '' }: { to: number; digits?: number; sign?: boolean; suffix?: string }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to)
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 900)
      setV(to * (1 - (1 - k) ** 3))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return (
    <span dir="ltr">
      {sign ? signed(v, digits) : v.toFixed(digits)}
      {suffix}
    </span>
  )
}

/** Width of the container, so text keeps its size on phones. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(320)
  useEffect(() => {
    if (!ref.current) return
    const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)))
    o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, w] as const
}

const nice = (max: number) => {
  const p = 10 ** Math.floor(Math.log10(max || 1))
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= max / 2.01)!
}

/** The running total, board by board. */
export function TrendChart({ points, unit }: { points: { value: number; label: string }[]; unit: string }) {
  const [ref, w] = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const id = useId()
  const h = 210
  const pad = { l: 38, r: 46, t: 14, b: 24 }
  let sum = 0
  const total = [0, ...points.map((p) => (sum += p.value))]
  const step = nice(Math.max(...total.map(Math.abs), 1))
  const lo = Math.floor(Math.min(...total) / step) * step
  const hi = Math.max(step, Math.ceil(Math.max(...total) / step) * step)
  const x = (i: number) => pad.l + (i * (w - pad.l - pad.r)) / (total.length - 1 || 1)
  const y = (v: number) => pad.t + ((hi - v) * (h - pad.t - pad.b)) / (hi - lo || 1)
  const line = total.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
  const end = total.at(-1)!
  return (
    <div className="mchart" ref={ref} dir="ltr">
      <svg
        width={w}
        height={h}
        role="img"
        aria-label={`מצטבר לפי בורדים: ${signed(end)} ${unit}`}
        onPointerMove={(e) => {
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left
          setAt(Math.max(1, Math.min(total.length - 1, Math.round(((px - pad.l) / (w - pad.l - pad.r)) * (total.length - 1)))))
        }}
        onPointerLeave={() => setAt(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#5b646d' : GRID} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={INK}>
              {t}
            </text>
          </g>
        ))}
        <path d={`${line}L${x(total.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={GAIN} opacity="0.1" />
        <path d={line} className="mtrend" pathLength={1} fill="none" stroke={GAIN} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {at !== null && <line x1={x(at)} x2={x(at)} y1={pad.t} y2={h - pad.b} stroke={INK} />}
        <circle cx={x(at ?? total.length - 1)} cy={y(total[at ?? total.length - 1])} r="5" fill={GAIN} stroke="#15181b" strokeWidth="2" />
        <text x={x(total.length - 1) + 9} y={y(end) + 4} fontSize="13" fontWeight="700" fill="#eceef0">
          {signed(end, 0)}
        </text>
        <text x={pad.l} y={h - 6} fontSize="11" fill={INK}>
          בורד 1
        </text>
        <text x={w - pad.r} y={h - 6} fontSize="11" fill={INK} textAnchor="end">
          בורד {points.length}
        </text>
      </svg>
      {at !== null && (
        <div className="mtip" id={id} dir="rtl" style={{ left: Math.min(Math.max(x(at), 90), w - 90) }}>
          <b dir="ltr">{signed(total[at])}</b> {unit} מצטבר
          <br />
          {points[at - 1].label}: <span dir="ltr">{signed(points[at - 1].value)}</span>
        </div>
      )}
    </div>
  )
}

/** Averages above and below zero, one bar each. */
export function DivergingBars({ rows, unit }: { rows: { label: string; value: number; n: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)))
  return (
    <div className="mbars" dir="rtl">
      {rows.map((r) => (
        <div key={r.label} className="mbar-row" title={`${r.label}: ${signed(r.value, 2)} ${unit} בממוצע, ${r.n} בורדים`}>
          <span className="mbar-label">
            {r.label}
            <small>{r.n} בורדים</small>
          </span>
          <span className="mbar-track" dir="ltr">
            <i
              className={r.value < 0 ? 'neg' : 'pos'}
              style={{ width: `${(Math.abs(r.value) / max) * 38}%`, background: r.value < 0 ? LOSS : GAIN }}
            />
            <b style={r.value < 0 ? { right: `calc(${50 + (Math.abs(r.value) / max) * 38}% + 6px)` } : { left: `calc(${50 + (Math.abs(r.value) / max) * 38}% + 6px)` }}>{signed(r.value)}</b>
          </span>
        </div>
      ))}
    </div>
  )
}

/** Share of a whole, as a ring with its number inside. */
export function Ring({ value, total, label }: { value: number; total: number; label: string }) {
  const k = total ? value / total : 0
  return (
    <div className="mring" title={`${label}: ${value} מתוך ${total}`}>
      <svg viewBox="0 0 100 100" width="104" height="104" role="img" aria-label={`${label}: ${value} מתוך ${total}`}>
        <circle cx="50" cy="50" r="42" fill="none" stroke={GRID} strokeWidth="9" />
        {k > 0 && <circle cx="50" cy="50" r="42" fill="none" stroke={GAIN} strokeWidth="9" strokeLinecap="round" pathLength={100} strokeDasharray={`${k * 100} 100`} transform="rotate(-90 50 50)" />}
        <text x="50" y="57" textAnchor="middle" fontSize="22" fontWeight="700" fill="#eceef0">
          {total ? Math.round(k * 100) + '%' : '–'}
        </text>
      </svg>
      <span>{label}</span>
      <small>
        {value} מתוך {total}
      </small>
    </div>
  )
}

/** The field on a board: how many tables got each score, and where this table stands. */
export function FieldChart({ rows, mine }: { rows: { score: number; times: number; text: string }[]; mine: number }) {
  const total = rows.reduce((n, r) => n + r.times, 0)
  const all = rows.some((r) => r.score === mine) ? rows : [...rows, { score: mine, times: 0, text: 'רק השולחן הזה' }]
  const list = [...all].sort((a, b) => b.score - a.score)
  const max = Math.max(...list.map((r) => r.times), 1)
  // The list scrolls on a phone: open it on this table's own row.
  const me = useRef<HTMLDivElement>(null)
  useEffect(() => {
    me.current?.scrollIntoView({ block: 'nearest' })
  }, [mine])
  return (
    <div className="mfield" dir="rtl">
      {list.map((r) => (
        <div key={r.score} ref={r.score === mine ? me : undefined} className={r.score === mine ? 'mfield-row me' : 'mfield-row'} title={`${r.times} מתוך ${total} שולחנות`}>
          <span className="mfield-score" dir="ltr">
            {signed(r.score, 0)}
          </span>
          <span className="mfield-bar">
            <i style={{ width: `${(r.times / max) * 100}%` }} />
            <b>{r.times}</b>
          </span>
          <span className="mfield-text">{r.score === mine ? 'אתם' : r.text}</span>
        </div>
      ))}
    </div>
  )
}
