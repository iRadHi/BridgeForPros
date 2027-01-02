import { useEffect, useRef } from 'react'

const COLORS = ['#4fd1a0', '#1d7a5a', '#eceef0', '#f2c14e', '#e5533d', '#4f9dd1']
const GRAVITY = 900
const between = (a: number, b: number) => a + Math.random() * (b - a)

/** Paper shot from both bottom corners, twice, then fluttering down over the whole screen. Plays once when shown. */
export default function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const w = window.innerWidth
    const h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = w * dpr
    canvas.height = h * dpr

    const perShot = w < 700 ? 45 : 80
    const paper = [0, 0.35].flatMap((delay) =>
      [0, 1].flatMap((side) =>
        Array.from({ length: perShot }, () => {
          // Fast enough to reach most of the height, aimed at the middle.
          const up = Math.sqrt(2 * GRAVITY * h) * between(0.75, 1.5)
          return {
            delay: delay + between(0, 0.12),
            x: side ? w + 10 : -10,
            y: h * 0.95,
            vx: (side ? -1 : 1) * w * between(0.15, 1.5),
            vy: -up,
            size: between(7, 13),
            round: Math.random() < 0.25,
            color: COLORS[Math.floor(Math.random() * COLORS.length)],
            angle: between(0, 6.3),
            spin: between(-6, 6),
            flip: between(0, 6.3),
            flipSpeed: between(6, 14),
            fall: between(110, 220),
          }
        }),
      ),
    )

    let frame = 0
    let start = 0
    let last = 0
    const draw = (now: number) => {
      start ||= now
      const dt = Math.min((now - (last || now)) / 1000, 0.04)
      last = now
      const time = (now - start) / 1000
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      let alive = false
      for (const p of paper) {
        if (time < p.delay) {
          alive = true
          continue
        }
        // Air slows the shot; going down, paper glides at its own speed and sways.
        p.vx *= Math.exp(-1.6 * dt)
        p.vy = Math.min(p.vy * Math.exp(-0.9 * dt) + GRAVITY * dt, p.fall)
        p.flip += p.flipSpeed * dt
        p.angle += p.spin * dt
        p.x += (p.vx + (p.vy > 0 ? Math.sin(p.flip / 3) * 60 : 0)) * dt
        p.y += p.vy * dt
        if (p.y > h + 20) continue
        alive = true
        g.save()
        g.translate(p.x, p.y)
        g.rotate(p.angle)
        g.scale(1, Math.cos(p.flip)) // turning over in the air
        g.fillStyle = p.color
        if (p.round) {
          g.beginPath()
          g.arc(0, 0, p.size / 2, 0, 7)
          g.fill()
        } else g.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5)
        g.restore()
      }
      if (alive) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={ref} className="confetti" aria-hidden />
}
