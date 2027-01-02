// Little synthesized sound effects, adapted from the Lenny numbers game. The card and the deal are recordings
// (Pixabay, by OxidVideos, free license): trimmed, the card slowed 1.95 times, the deal sped up 1.3 times.
// Sound is on by default; the player can turn it off in the profile page.

import cardUrl from '../assets/card.wav'
import dealUrl from '../assets/deal.wav'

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

/** A soft brush of paper: it swells and fades (a sudden start sounds like a shot), its colour gliding. */
function slide(t0: number, d: number, from: number, to: number, vol: number) {
  const c = audio()
  if (!c) return
  try {
    const n = Math.ceil(c.sampleRate * d)
    const buf = c.createBuffer(1, n, c.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * (i / n) ** 0.7) ** 2
    const src = c.createBufferSource()
    const f = c.createBiquadFilter()
    const g = c.createGain()
    const t = c.currentTime + t0
    f.type = 'bandpass'
    f.frequency.setValueAtTime(from, t)
    f.frequency.exponentialRampToValueAtTime(to, t + d)
    f.Q.value = 0.6
    g.gain.value = vol
    src.buffer = buf
    src.connect(f).connect(g).connect(c.destination)
    src.start(t)
  } catch {
    /* sound is optional */
  }
}

const clips = new Map<string, Promise<AudioBuffer>>()
function load(c: AudioContext, url: string) {
  let clip = clips.get(url)
  if (!clip) {
    clip = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => c.decodeAudioData(b))
    clip.catch(() => clips.delete(url)) // offline: try again next time
    clips.set(url, clip)
  }
  return clip
}

/** Play a recording. */
function play(url: string, vol: number) {
  const c = audio()
  if (!c) return
  load(c, url)
    .then((buf) => {
      const src = c.createBufferSource()
      const g = c.createGain()
      src.buffer = buf
      g.gain.value = vol
      src.connect(g).connect(c.destination)
      src.start()
    })
    .catch(() => {
      /* sound is optional */
    })
}

export const Snd = {
  // ---- the card table ----
  card() {
    play(cardUrl, 0.0235)
  },
  deal() {
    play(dealUrl, 0.315)
    if (ctx) load(ctx, cardUrl).catch(() => {}) // ready for the first card
  },
  /** A trick gathered: mine rises, theirs falls. */
  trick(mine: boolean) {
    slide(0, 0.24, 1800, 1000, 0.02)
    tone(mine ? 587 : 330, 0.03, 0.16, 'triangle', 0.013)
    tone(mine ? 880 : 247, 0.11, 0.2, 'triangle', 0.012)
  },
  /** A bid rises with its level; pass is a soft tap, a double a low double knock. */
  bid(call: string) {
    if (call === 'P') return tone(300, 0, 0.09, 'sine', 0.12)
    if (call[0] === 'X') return [0, 0.09].forEach((t) => tone(196, t, 0.1, 'square', 0.07))
    const f = 392 * 2 ** ((Number(call[0]) - 1) / 6)
    tone(f, 0, 0.12, 'triangle', 0.18)
    tone(f * 1.5, 0.06, 0.16, 'sine', 0.1)
  },
  alert() {
    tone(1175, 0, 0.12, 'sine', 0.18)
    tone(1568, 0.1, 0.22, 'sine', 0.16)
  },
  turn() {
    tone(784, 0, 0.14, 'sine', 0.13)
  },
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
  /** A puzzle solved: a quiet rising chord that rings out, with the confetti. */
  solved() {
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.7, 'sine', 0.05))
    tone(2093, 0.4, 0.8, 'sine', 0.012)
  },
  soft() {
    ;[392, 523.25, 659.25].forEach((f, i) => tone(f, i * 0.14, 0.3, 'triangle', 0.2))
  },
}
