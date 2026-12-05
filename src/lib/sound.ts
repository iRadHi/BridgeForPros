// Little synthesized sound effects (no audio files), adapted from the Lenny numbers game.
// Sound is on by default; the player can turn it off in the profile page.

const KEY = 'bh-sound'
export const soundOn = () => localStorage.getItem(KEY) !== 'off'
export const setSoundOn = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

let ctx: AudioContext | null = null
const audio = () => {
  if (!soundOn()) return null
  try {
    if (!ctx) {
      const C =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (C) ctx = new C()
    }
    if (ctx?.state === 'suspended') ctx.resume()
  } catch {
    return null
  }
  return ctx
}

function tone(f: number, t0: number, d: number, type: OscillatorType = 'sine', vol = 0.25, to?: number) {
  const c = audio()
  if (!c) return
  try {
    const o = c.createOscillator()
    const g = c.createGain()
    const t = c.currentTime + t0
    o.type = type
    o.frequency.setValueAtTime(f, t)
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, t + d)
    o.connect(g)
    g.connect(c.destination)
    o.start(t)
    o.stop(t + d + 0.03)
  } catch {
    /* sound is optional */
  }
}

export const Snd = {
  correct() {
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.085, 0.26, 'triangle', 0.26))
  },
  partial() {
    tone(523.25, 0, 0.18, 'triangle', 0.2)
    tone(659.25, 0.1, 0.24, 'triangle', 0.2)
  },
  wrong() {
    tone(250, 0, 0.2, 'sine', 0.24, 160)
    tone(190, 0.14, 0.26, 'sine', 0.2, 120)
  },
  /** One star landing; i = 0..4 rises in pitch. */
  star(i: number) {
    tone(660 + i * 180, 0, 0.3, 'triangle', 0.28)
    tone(990 + i * 270, 0.06, 0.3, 'sine', 0.12)
  },
  win() {
    ;[523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) => tone(f, i * 0.11, 0.34, 'triangle', 0.26))
  },
  soft() {
    ;[392, 523.25, 659.25].forEach((f, i) => tone(f, i * 0.14, 0.3, 'triangle', 0.2))
  },
}
