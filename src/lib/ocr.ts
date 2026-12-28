/**
 * Read a bridge problem from a scanned book image, without AI: Tesseract OCR + layout rules.
 *
 * 1. Prepare: grayscale, ×3, contrast stretch, black/white.
 * 2. Page pass: words and lines with positions.
 * 3. Hands: 4 short lines stacked in one column. Each line = suit symbol + ranks. The symbol is skipped
 *    (suits always go ♠♥♦♣ top to bottom); the ranks are re-read with only "AKQJ1098765432" allowed.
 *    Ranks must go down in order and a hand must have 13 cards – anything else is dropped.
 * 4. Suit symbols elsewhere (auction, text) are recognised by comparing them with the symbols cut
 *    from this image's own hands.
 * 5. Auction table under a header of seats; dealer, vulnerability, contract, lead from the text.
 *
 * Whatever comes out is a draft: the coach checks and fixes it (source 'ocr').
 */
import { PSM, createWorker, type Worker } from 'tesseract.js'
import {
  RANKS,
  SEATS,
  SUITS,
  contractFromAuction,
  emptyBoard,
  nextSeat,
  type Board,
  type Seat,
  type Vul,
} from './board'

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
interface Word extends Box {
  t: string
}
interface Line extends Box {
  t: string
  words: Word[]
}
interface Seg extends Box {
  t: string
}

/** Black/white page: ink[y * w + x] = 1 for ink. */
interface Page {
  canvas: HTMLCanvasElement
  ink: Uint8Array
  w: number
  h: number
}

const SCALE = 3

async function prepare(image: Blob): Promise<Page> {
  const bmp = await createImageBitmap(image)
  const w = bmp.width * SCALE
  const h = bmp.height * SCALE
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const px = img.data
  const gray = new Uint8Array(w * h)
  const hist = new Array(256).fill(0)
  for (let i = 0; i < gray.length; i++) {
    const g = Math.round(0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2])
    gray[i] = g
    hist[g]++
  }
  // Contrast stretch (2% black, 1% white clipped), then threshold in the middle.
  let lo = 0
  let below = hist[0]
  while (lo < 255 && below < gray.length * 0.02) below += hist[++lo]
  let hi = 255
  let above = hist[255]
  while (hi > 0 && above < gray.length * 0.01) above += hist[--hi]
  const cut = (lo + hi) / 2
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < gray.length; i++) {
    const on = gray[i] <= cut
    ink[i] = on ? 1 : 0
    const v = on ? 0 : 255
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v
    px[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return { canvas, ink, w, h }
}

/**
 * A page in two columns – the story on the left, the diagram on the right – read as one mixes their
 * lines. The x where the diagram's column starts (in the image's own pixels), or null: a strip with no
 * ink from top to bottom, with only running text left of it.
 */
function columnCut(p: Page, lines: Line[]): number | null {
  const min = p.w * 0.015
  let start = -1
  for (let x = Math.floor(p.w * 0.15); x < p.w * 0.6; x++) {
    let n = 0
    for (let y = 0; y < p.h && n < 3; y++) n += p.ink[y * p.w + x]
    if (n < 3) {
      if (start < 0) start = x
      continue
    }
    if (start >= 0 && x - start >= min) {
      const words = lines.flatMap((l) => l.words.filter((w) => w.x1 <= x))
      const real = words.filter((w) => /^[A-Za-z’'.,?;-]{2,}$/.test(w.t))
      const rows = new Set(real.map((w) => Math.round(w.y0 / (16 * SCALE))))
      if (real.length >= 12 && real.length >= words.length * 0.6 && rows.size >= 4) return Math.round((start + (x - start) / 4) / SCALE)
    }
    start = -1
  }
  return null
}

async function crop(image: Blob, x0: number, x1: number): Promise<Blob> {
  const bmp = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(x1, bmp.width) - x0
  canvas.height = bmp.height
  canvas.getContext('2d')!.drawImage(bmp, -x0, 0)
  return new Promise((ok) => canvas.toBlob((b) => ok(b!)))
}

// ---------- pixels ----------

/** A crop for Tesseract, kept inside the page (a crop past the edge crashes it). */
function rect(p: Page, left: number, top: number, width: number, height: number) {
  const l = Math.max(0, Math.round(left))
  const t = Math.max(0, Math.round(top))
  return {
    left: l,
    top: t,
    width: Math.max(1, Math.min(p.w - l, Math.round(left + width) - l)),
    height: Math.max(1, Math.min(p.h - t, Math.round(top + height) - t)),
  }
}

const clampBox = (p: Page, b: Box): Box => ({
  x0: Math.max(0, Math.floor(b.x0)),
  y0: Math.max(0, Math.floor(b.y0)),
  x1: Math.min(p.w, Math.ceil(b.x1)),
  y1: Math.min(p.h, Math.ceil(b.y1)),
})

/** Column ranges that have ink inside the box (separated by blank columns). */
function blobs(p: Page, box: Box, minGap = 2): [number, number][] {
  const b = clampBox(p, box)
  const out: [number, number][] = []
  let start = -1
  let blank = 0
  for (let x = b.x0; x < b.x1; x++) {
    let n = 0
    for (let y = b.y0; y < b.y1 && n < 2; y++) n += p.ink[y * p.w + x]
    if (n >= 2) {
      if (start < 0) start = x
      blank = 0
    } else if (start >= 0 && ++blank >= minGap) {
      out.push([start, x - blank + 1])
      start = -1
      blank = 0
    }
  }
  if (start >= 0) out.push([start, b.x1])
  return out
}

const N = 20
/** Ink inside the box, cropped to its ink and scaled to N×N (fraction of ink per cell). */
function shape(p: Page, box: Box): Float32Array | null {
  const b = clampBox(p, box)
  let x0 = b.x1, x1 = b.x0, y0 = b.y1, y1 = b.y0 // prettier-ignore
  for (let y = b.y0; y < b.y1; y++)
    for (let x = b.x0; x < b.x1; x++)
      if (p.ink[y * p.w + x]) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x + 1)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y + 1)
      }
  if (x1 - x0 < 4 || y1 - y0 < 4) return null
  // A pixel spread over the grid cells it covers: symbols of different sizes stay comparable (whole pixels
  // put in one cell each make stripes, and those hid the difference between ♠ and ♣).
  const cover = (n: number) =>
    Array.from({ length: n }, (_, k) => {
      const out: [number, number][] = []
      for (let i = Math.floor((k * N) / n); i < N && i < ((k + 1) * N) / n; i++)
        out.push([i, Math.min(i + 1, ((k + 1) * N) / n) - Math.max(i, (k * N) / n)])
      return out
    })
  const rows = cover(y1 - y0)
  const cols = cover(x1 - x0)
  const v = new Float32Array(N * N)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (p.ink[y * p.w + x]) for (const [i, a] of rows[y - y0]) for (const [j, b] of cols[x - x0]) v[i * N + j] += a * b
  return v
}

/** Similarity of two shapes (rows: only these rows of the N×N grid). */
function corr(a: Float32Array, b: Float32Array, rows = N) {
  a = a.subarray(0, rows * N)
  b = b.subarray(0, rows * N)
  const ma = a.reduce((s, x) => s + x, 0) / a.length
  const mb = b.reduce((s, x) => s + x, 0) / b.length
  let ab = 0, aa = 0, bb = 0 // prettier-ignore
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb)
    aa += (a[i] - ma) ** 2
    bb += (b[i] - mb) ** 2
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0
}

/** Suit symbols cut from this image's hands: templates[suitIndex] = shapes. */
type Templates = Float32Array[][]

/** ♠ and ♣ without badly cut symbols (a void's ♣ with its dash): of shapes that don't match, those like the other black ones stay. */
function goodTemplates(all: Templates): Templates {
  const flat = [...all[0], ...all[3]]
  const fit = (t: Float32Array) => flat.reduce((sum, x) => sum + corr(t, x), 0)
  return all.map((list, suit) => {
    if (suit === 1 || suit === 2) return list
    const kept: Float32Array[] = []
    for (const t of [...list].sort((a, b) => fit(b) - fit(a))) if (!kept.length || kept.some((k) => corr(k, t) >= 0.5)) kept.push(t)
    return kept
  })
}

function classifySuit(p: Page, box: Box, templates: Templates): { suit: number; score: number } | null {
  const s = shape(p, box)
  if (!s) return null
  // Average over this suit's templates, so one badly cut symbol doesn't decide.
  let best = { suit: -1, score: -1 }
  templates.forEach((list, suit) => {
    if (!list.length) return
    const score = list.reduce((sum, t) => sum + corr(s, t), 0) / list.length
    if (score > best.score) best = { suit, score }
  })
  // ♠ and ♣ differ only at the top (a point vs a round lobe): decide between them by the top rows.
  if ((best.suit === 0 || best.suit === 3) && templates[0].length && templates[3].length) {
    const top = (list: Float32Array[]) => list.reduce((sum, t) => sum + corr(s, t, Math.round(N * 0.4)), 0) / list.length
    const d = top(templates[0]) - top(templates[3])
    // Too close to call: better unread ("?" for the coach) than the wrong suit. In the sample books every
    // wrong ♠/♣ was decided by less than this. In print where the two look much alike the scores are all
    // close: there it counts how far towards one of them the symbol is.
    const pairs = templates[0].flatMap((a) => templates[3].map((b) => corr(a, b, Math.round(N * 0.4))))
    const apart = 1 - pairs.reduce((sum, x) => sum + x, 0) / pairs.length
    if (Math.abs(d) < 0.04 && Math.abs(d) < apart * 0.3) return null
    best.suit = d > 0 ? 0 : 3
  }
  return best.suit >= 0 ? best : null
}

// ---------- layout ----------

const norm = (s: string) => s.replace(/\s+/g, '').replace(/10/g, 'T').replace(/[—–_]/g, '-')
const validHolding = (s: string) =>
  s === '-' || (/^[AKQJT2-9]+$/.test(s) && [...s].every((c, i, a) => i === 0 || RANKS.indexOf(a[i - 1]) < RANKS.indexOf(c)))

/** Split each line into pieces at big horizontal gaps (a hand line next to an auction column). */
function segments(lines: Line[]): Seg[] {
  const segs: Seg[] = []
  for (const l of lines) {
    let cur: Seg | null = null
    for (const wd of l.words) {
      const h = Math.max(wd.y1 - wd.y0, cur ? cur.y1 - cur.y0 : 0)
      const glyphOnly = cur && cur.t.length <= 2 && !/[0-9AKQJ]/.test(cur.t)
      if (cur && wd.x0 - cur.x1 > (glyphOnly ? 3 : 1.2) * h) {
        segs.push(cur)
        cur = null
      }
      if (!cur) cur = { x0: wd.x0, x1: wd.x1, y0: wd.y0, y1: wd.y1, t: wd.t }
      else cur = { x0: cur.x0, x1: wd.x1, y0: Math.min(cur.y0, wd.y0), y1: Math.max(cur.y1, wd.y1), t: cur.t + ' ' + wd.t }
    }
    if (cur) segs.push(cur)
  }
  return segs
}

/**
 * Two hand lines the OCR read as one tall line ("♦AKQJ6" over "♣863" → "p4 ar Q I?"): cut at the blank
 * rows between them. The text is lost; the ranks are read from the pixels anyway.
 */
function splitTall(p: Page, segs: Seg[]): Seg[] {
  const usual = segs.map((s) => s.y1 - s.y0).sort((a, b) => a - b)[segs.length >> 1]
  return segs.flatMap((s) => {
    if (s.y1 - s.y0 < usual * 1.8 || s.t.replace(/\s/g, '').length > 12) return [s]
    const rows: [number, number][] = []
    for (let y = s.y0; y < s.y1; y++) {
      if (!p.ink.subarray(y * p.w + s.x0, y * p.w + s.x1).includes(1)) continue
      const last = rows[rows.length - 1]
      if (last && y - last[1] < usual * 0.1) last[1] = y + 1
      else rows.push([y, y + 1])
    }
    const lines = rows.filter(([a, b]) => b - a > usual * 0.5)
    return lines.length < 2 ? [s] : lines.map(([y0, y1]) => ({ ...s, y0: y0 - 4, y1: y1 + 4, t: '' }))
  })
}

/**
 * Valid readings of the ranks in one crop. Tesseract sometimes drops a thin character ("KQ104" → "KQ04"),
 * so read it twice – as a line and as raw text – with a margin, and keep every valid reading.
 */
async function readRanks(p: Page, ranks: Worker, left: number, top: number, width: number, height: number) {
  const out: string[] = []
  for (const psm of [PSM.SINGLE_LINE, PSM.RAW_LINE]) {
    await ranks.setParameters({ tessedit_pageseg_mode: psm })
    const r = await ranks.recognize(p.canvas, { rectangle: rect(p, left, top, width + height * 0.4, height) })
    const n = norm(r.data.text)
    if (validHolding(n) && !out.includes(n)) out.push(n)
  }
  return out
}

/** First combination (in order of preference) of one reading per line that makes 13 cards. */
function pick13(options: string[][]): string[] | null {
  const go = (i: number, acc: string[]): string[] | null => {
    if (i === options.length) return acc.join('').length === 13 ? acc : null
    for (const o of options[i]) {
      const r = go(i + 1, [...acc, o])
      if (r) return r
    }
    return null
  }
  return options.length === 4 ? go(0, []) : null
}

interface FoundHand {
  holdings: string[]
  box: Box
  /** Where each line's suit symbol is. */
  glyphs: Box[]
}

/** Words that are never part of a hand line: seat labels ("NORTH" above a hand) and auction words. */
const NOT_HAND = /^(north|south|east|west|pass|all|dbl|double|redouble)$/i

/**
 * Readings of a hand line from the page's own OCR text, for when the ranks-only pass drops a character
 * ("AKS" for A K 5, "Ql0864" for Q 10 8 6 4). The suit symbol may be stuck to the front.
 */
export function pageReadings(t: string): string[] {
  const tok = t.trim().split(/\s+/).pop() ?? ''
  const out: string[] = []
  for (const base of [tok, tok.slice(1)])
    for (const one of ['1', '']) {
      const n = norm(base.replace(/[Il|]/g, one).replace(/[Ss]/g, '5').replace(/[Oo]/g, '0').replace(/Y/g, '9'))
      if (n && n !== '-' && validHolding(n) && !out.includes(n)) out.push(n)
    }
  return out
}

async function findHands(p: Page, segs: Seg[], ranks: Worker): Promise<FoundHand[]> {
  const cand = segs
    .filter((s) => s.t.replace(/\s/g, '').length <= 12 && !s.t.split(/\s+/).some((w) => NOT_HAND.test(w)))
    .sort((a, b) => a.y0 - b.y0)
  const used = new Set<Seg>()
  const hands: FoundHand[] = []
  for (const s of cand) {
    if (used.has(s)) continue
    const lh = s.y1 - s.y0
    const grp = [s]
    let last = s
    for (const t of cand) {
      if (grp.length === 4) break
      if (used.has(t) || grp.includes(t)) continue
      if (t.y0 > last.y0 + 0.5 * lh && t.y0 - last.y0 < 2.3 * lh && Math.abs(t.x0 - s.x0) < 1.5 * lh) {
        grp.push(t)
        last = t
      }
    }
    if (grp.length < 4) continue
    const H = grp.map((g) => g.y1 - g.y0).sort((a, b) => a - b)[1]
    const colX = [...grp.map((g) => g.x0)].sort((a, b) => a - b)[1]
    // Each line: every reading that is a valid holding, best guess first.
    const options: string[][] = []
    const glyphs: Box[] = []
    for (const g of grp) {
      // The suit symbol is the first ink blob near the column start.
      const bl = blobs(p, { x0: colX - 1.5 * H, x1: colX + 1.3 * H, y0: g.y0, y1: g.y1 }, Math.max(2, H * 0.08))
      const near = bl.filter(([, b]) => b > colX - 0.3 * H)
      const first = near[0]
      glyphs.push(first ? { x0: first[0], x1: first[1], y0: g.y0, y1: g.y1 } : { x0: colX, x1: colX + 0.95 * H, y0: g.y0, y1: g.y1 })
      const starts = [...bl.slice(0, 3).map(([, b]) => b + 0.1 * H), colX + 0.95 * H, colX + 1.2 * H, colX + 0.75 * H, colX + 1.5 * H]
      const found: string[] = []
      for (const left of [...new Set(starts.map(Math.round))]) {
        if (left >= g.x1 || left < g.x0 - 2 * H) continue
        for (const n of await readRanks(p, ranks, left, g.y0 - 6, g.x1 - left + 8, g.y1 - g.y0 + 12))
          if (!found.includes(n)) found.push(n)
      }
      for (const n of pageReadings(g.t)) if (!found.includes(n)) found.push(n)
      if (g.x1 - colX < 2.2 * H) found.push('-') // symbol + dash or nothing = void
      options.push(found.map((x) => (x === '-' ? '' : x)))
    }
    const holdings = pick13(options)
    if (holdings) {
      grp.forEach((g) => used.add(g))
      hands.push({
        holdings,
        glyphs,
        box: { x0: colX, y0: grp[0].y0, x1: Math.max(...grp.map((g) => g.x1)), y1: grp[3].y1 },
      })
    }
  }
  return hands
}

/** The page at its original size (1:SCALE): a cell is ink if a third of its pixels are. */
function smallInk(p: Page) {
  const sw = Math.floor(p.w / SCALE)
  const sh = Math.floor(p.h / SCALE)
  const small = new Uint8Array(sw * sh)
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      let n = 0
      for (let dy = 0; dy < SCALE; dy++)
        for (let dx = 0; dx < SCALE; dx++) n += p.ink[(y * SCALE + dy) * p.w + x * SCALE + dx]
      small[y * sw + x] = n * 3 >= SCALE * SCALE ? 1 : 0
    }
  return { small, sw, sh }
}

/**
 * The N/W/E/S compass box (a drawn frame or a solid black square): ink in straight runs longer than
 * any letter, forming a roughly square shape of diagram size. null if there is none.
 */
function findCompass(p: Page): Box | null {
  const { small, sw, sh } = smallInk(p)
  const RUN = 28 // original pixels; letters are ~17 high
  const mask = new Uint8Array(sw * sh)
  for (let x = 0; x < sw; x++)
    for (let y = 0; y < sh; ) {
      if (!small[y * sw + x]) {
        y++
        continue
      }
      let e = y
      while (e < sh && small[e * sw + x]) e++
      if (e - y >= RUN) for (let k = y; k < e; k++) mask[k * sw + x] = 1
      y = e
    }
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; ) {
      if (!small[y * sw + x]) {
        x++
        continue
      }
      let e = x
      while (e < sw && small[y * sw + e]) e++
      if (e - x >= RUN) for (let k = x; k < e; k++) mask[y * sw + k] = 1
      x = e
    }
  // Connected pieces of the mask; the box is one of diagram size and about square.
  const seen = new Uint8Array(sw * sh)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue
    let x0 = sw, x1 = 0, y0 = sh, y1 = 0 // prettier-ignore
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      const x = j % sw
      const y = (j - x) / sw
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x + 1)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y + 1)
      for (const k of [j - 1, j + 1, j - sw, j + sw])
        if (k >= 0 && k < mask.length && mask[k] && !seen[k] && Math.abs((k % sw) - x) <= 1) {
          seen[k] = 1
          stack.push(k)
        }
    }
    const w = x1 - x0
    const h = y1 - y0
    if (w >= 28 && h >= 28 && w <= 140 && h <= 140 && w / h > 0.6 && w / h < 1.7)
      return { x0: x0 * SCALE, y0: y0 * SCALE, x1: x1 * SCALE, y1: y1 * SCALE }
  }
  return null
}

/** Ink bounding box inside a box, or null. */
function inkBox(p: Page, box: Box): Box | null {
  const b = clampBox(p, box)
  let x0 = b.x1, x1 = b.x0, y0 = b.y1, y1 = b.y0 // prettier-ignore
  for (let y = b.y0; y < b.y1; y++)
    for (let x = b.x0; x < b.x1; x++)
      if (p.ink[y * p.w + x]) {
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        if (y >= y1) y1 = y + 1
      }
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null
}

/**
 * More hands, found by their suit symbols: the OCR's lines often swallow a hand that sits next to the
 * compass box or the auction. Using the symbols of a hand already read as templates, look for four
 * symbols stacked at the same spacing (♠ ♥ ♦ ♣) and read the ranks right of each.
 * Works on a 1:SCALE copy of the page, so it is quick.
 */
async function findMoreHands(p: Page, known: FoundHand[], ranks: Worker): Promise<FoundHand[]> {
  const ref = known[0]
  const boxes = ref.glyphs.map((g) => inkBox(p, g))
  if (boxes.some((b) => !b)) return []
  const G = boxes as Box[]
  const { small, sw, sh } = smallInk(p)
  const integral = new Int32Array((sw + 1) * (sh + 1))
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++)
      integral[(y + 1) * (sw + 1) + x + 1] =
        small[y * sw + x] + integral[y * (sw + 1) + x + 1] + integral[(y + 1) * (sw + 1) + x] - integral[y * (sw + 1) + x]
  const inkIn = (x: number, y: number, w: number, h: number) =>
    integral[(y + h) * (sw + 1) + x + w] - integral[y * (sw + 1) + x + w] - integral[(y + h) * (sw + 1) + x] + integral[y * (sw + 1) + x]

  const templates = G.map((g) => {
    const x0 = Math.floor(g.x0 / SCALE), y0 = Math.floor(g.y0 / SCALE) // prettier-ignore
    const w = Math.max(1, Math.ceil(g.x1 / SCALE) - x0), h = Math.max(1, Math.ceil(g.y1 / SCALE) - y0) // prettier-ignore
    const bits = new Uint8Array(w * h)
    let n = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) n += bits[y * w + x] = small[(y0 + y) * sw + x0 + x]
    return { x0, y0, w, h, bits, n }
  })
  // Dice similarity of template t placed at (x, y).
  const score = (t: (typeof templates)[number], x: number, y: number) => {
    if (x < 0 || y < 0 || x + t.w > sw || y + t.h > sh) return 0
    const n = inkIn(x, y, t.w, t.h)
    if (n < t.n * 0.6 || n > t.n * 1.5) return 0
    let both = 0
    for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) both += t.bits[j * t.w + i] & small[(y + j) * sw + x + i]
    return (2 * both) / (n + t.n)
  }
  const best = (t: (typeof templates)[number], x: number, y: number, r: number) => {
    let b = { s: 0, x, y }
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const s = score(t, x + dx, y + dy)
        if (s > b.s) b = { s, x: x + dx, y: y + dy }
      }
    return b
  }

  const taken = known.map((h) => h.box)
  const overlaps = (b: Box) => taken.some((k) => b.x0 < k.x1 && b.x1 > k.x0 && b.y0 < k.y1 && b.y1 > k.y0)
  const found: FoundHand[] = []
  const [t0] = templates
  const peaks: { s: number; x: number; y: number }[] = []
  for (let y = 0; y + t0.h <= sh; y++)
    for (let x = 0; x + t0.w <= sw; x++) {
      const s = score(t0, x, y)
      if (s > 0.6) peaks.push({ s, x, y })
    }
  peaks.sort((a, b) => b.s - a.s)
  const H = ref.glyphs[0].y1 - ref.glyphs[0].y0 // line height (full scale)
  const tried: { x: number; y: number }[] = []
  for (const pk of peaks) {
    // Each spot once (neighbouring positions of one match score almost the same), and only a few spots.
    if (tried.some((t) => Math.abs(t.x - pk.x) < t0.w * 2 && Math.abs(t.y - pk.y) < t0.h * 2)) continue
    if (tried.length >= 12) break
    tried.push(pk)
    // The other three symbols at the reference hand's offsets.
    const stack = [pk]
    for (let i = 1; i < 4; i++) {
      const b = best(templates[i], pk.x + templates[i].x0 - t0.x0, pk.y + templates[i].y0 - t0.y0, 3)
      if (b.s < 0.5) break
      stack.push(b)
    }
    if (stack.length < 4) continue
    const glyphs = stack.map((g, i) => ({
      x0: g.x * SCALE,
      x1: (g.x + templates[i].w) * SCALE,
      y0: g.y * SCALE - (G[i].y0 - ref.glyphs[i].y0),
      y1: g.y * SCALE - (G[i].y0 - ref.glyphs[i].y0) + (ref.glyphs[i].y1 - ref.glyphs[i].y0),
    }))
    const box = { x0: glyphs[0].x0, y0: glyphs[0].y0, x1: glyphs[0].x1 + H, y1: glyphs[3].y1 }
    if (overlaps(box)) continue
    // Each line: the ranks run right of the symbol until a wide gap (fonts space letters differently,
    // so try a narrow and a wide gap; the 13-card check picks).
    const options: string[][] = []
    let right = box.x1
    for (const g of glyphs) {
      const bl = blobs(p, { x0: g.x1 + 0.05 * H, x1: g.x1 + 9 * H, y0: g.y0, y1: g.y1 }, Math.max(2, H * 0.08))
      const endAt = (gap: number) => {
        let end = -1
        for (const [a, b] of bl) {
          if (end >= 0 && a - end > gap * H) break
          if (end < 0 && a - g.x1 > 1.2 * H) break
          end = b
        }
        return end
      }
      const ends = [...new Set([endAt(1.0), endAt(1.8)])].filter((e) => e > 0)
      const readings: string[] = []
      for (const end of ends) {
        right = Math.max(right, end)
        for (const left of [g.x1 + 0.1 * H, g.x1 + 0.3 * H]) {
          for (const n of await readRanks(p, ranks, left, g.y0 - 6, end - left + 8, g.y1 - g.y0 + 12))
            if (!readings.includes(n)) readings.push(n)
        }
      }
      if (!ends.length || ends[0] - g.x1 < 1.3 * H) readings.push('-')
      options.push(readings.map((x) => (x === '-' ? '' : x)))
    }
    const holdings = pick13(options)
    if (!holdings) continue
    const hand = { holdings, glyphs, box: { ...box, x1: right } }
    found.push(hand)
    taken.push(hand.box)
  }
  return found
}

/** Seat names printed alone above hands ("NORTH", or "WEST   EAST" on one line) – not an auction header. */
export function seatLabels(lines: Line[]): { seat: Seat; box: Box }[] {
  const out: { seat: Seat; box: Box }[] = []
  for (const l of lines) {
    const ws = l.words.filter((w) => /[a-z]/i.test(w.t)) // "| SOUTH": the bar is scan noise
    if (!ws.length || ws.length > 2 || !ws.every((w) => /^(north|south|east|west)$/i.test(w.t.trim()))) continue
    for (const w of ws) out.push({ seat: w.t.trim()[0].toUpperCase() as Seat, box: w })
  }
  return out
}

/**
 * Seats. A hand right under a seat label takes that seat. Otherwise, with a compass box: above it
 * North, below South, beside it West/East. Without one: the top hand is North, the others by where
 * they sit compared with it.
 */
export function seatHands(hands: FoundHand[], compass: Box | null, labels: { seat: Seat; box: Box }[] = []): Partial<Record<Seat, FoundHand>> {
  const out: Partial<Record<Seat, FoundHand>> = {}
  const sorted = [...hands].sort((a, b) => a.box.y0 - b.box.y0)
  const put = (seat: Seat, hand: FoundHand) => {
    if (!out[seat]) out[seat] = hand // a second "variant" of the same seat is left for the coach
  }
  if (labels.length) {
    const rest: FoundHand[] = []
    for (const hand of sorted) {
      const b = hand.box
      const lh = (b.y1 - b.y0) / 4
      const label = labels
        .filter((x) => x.box.y1 <= b.y0 + lh * 0.5 && b.y0 - x.box.y1 < lh * 1.5)
        .filter((x) => (x.box.x0 + x.box.x1) / 2 > b.x0 - lh * 2 && (x.box.x0 + x.box.x1) / 2 < b.x1 + lh)
        .sort((x, y) => y.box.y1 - x.box.y1)[0]
      if (label && !out[label.seat]) out[label.seat] = hand
      else rest.push(hand)
    }
    if (!rest.length) return out
    // Hands without a label: by the usual rules among all the hands, into the seats still free.
    const all = seatHands(sorted, compass)
    for (const seat of SEATS) if (all[seat] && rest.includes(all[seat]!)) put(seat, all[seat]!)
    return out
  }
  if (compass) {
    const cx = (compass.x0 + compass.x1) / 2
    for (const hand of sorted) {
      const b = hand.box
      if (b.y1 <= compass.y0 + (compass.y1 - compass.y0) * 0.25 && b.x1 > compass.x0 - 200 && b.x0 < compass.x1 + 200) put('N', hand)
      else if (b.y0 >= compass.y1 - (compass.y1 - compass.y0) * 0.25 && b.x1 > compass.x0 - 200 && b.x0 < compass.x1 + 200) put('S', hand)
      else put((b.x0 + b.x1) / 2 < cx ? 'W' : 'E', hand)
    }
    return out
  }
  const north = sorted[0]
  if (!north) return out
  out.N = north
  const h = (north.box.y1 - north.box.y0) / 4
  for (const hand of sorted.slice(1)) {
    const dx = hand.box.x0 - north.box.x0
    put(Math.abs(dx) < 3 * h ? 'S' : dx < 0 ? 'W' : 'E', hand)
  }
  return out
}

/** A line of running text (mostly real words), not part of a diagram. */
const wordy = (l: Line) => l.words.filter((w) => /^[A-Za-z’'.,?;-]{2,}$/.test(w.t)).length >= l.words.length * 0.6

// ---------- auction ----------

const seatWord = (t: string): Seat | null => {
  // "Ww" / "WwW": an italic W read as several letters.
  const m = /^(north|south|east|west|[nsew][a-z]?|([nsew])\2{1,2})\.?$/i.exec(t.trim())
  return m ? (m[1][0].toUpperCase() as Seat) : null
}

interface Auction {
  dealerGuess: Seat
  calls: string[]
  box: Box
}

/**
 * Auction table: a header line of seats (clockwise; or just South/North), then the calls under it.
 * The rows and cells are cut by the ink itself (the OCR's own lines often merge two auction rows).
 */
async function readAuction(
  p: Page,
  lines: Line[],
  templates: Templates,
  dealer: Seat | null,
  w: Workers,
  compass: Box | null,
  /** The hands and the compass: words in them are not the table's, nor the question's. */
  diagram: Box[],
): Promise<Auction | null> {
  // The compass box's own letters (N W E S) are not a header.
  const inCompass = (b: Box) =>
    !!compass && b.x0 >= compass.x0 - 4 && b.x1 <= compass.x1 + 4 && b.y0 >= compass.y0 - 4 && b.y1 <= compass.y1 + 4
  for (const l of lines) {
    const heads = l.words.map((wd) => ({ wd, seat: inCompass(wd) ? null : seatWord(wd.t) })).filter((x) => x.seat)
    if (heads.length < 2 || heads.length > 4) continue
    // Three seats in a row and a short word where the fourth belongs: a seat letter read wrong ("B" for S).
    if (heads.length === 3) {
      const mid = (b: Box) => (b.x0 + b.x1) / 2
      const gap = (mid(heads[2].wd) - mid(heads[0].wd)) / 2
      const free = l.words.filter((wd) => wd.t.length <= 2 && !inCompass(wd) && !heads.some((x) => x.wd === wd) && !diagram.some((b) => wd.x0 < b.x1 && wd.x1 > b.x0 && wd.y0 < b.y1 && wd.y1 > b.y0))
      const at = (x: number) => free.find((wd) => Math.abs(mid(wd) - x) < gap * 0.3)
      const before = at(mid(heads[0].wd) - gap)
      const after = at(mid(heads[2].wd) + gap)
      const fourth = nextSeat(heads[2].seat!)
      if (before) heads.unshift({ wd: before, seat: fourth })
      else if (after) heads.push({ wd: after, seat: fourth })
    }
    const seats = heads.map((x) => x.seat!)
    if (new Set(seats).size !== seats.length) continue
    const clockwise = seats.every((s, i) => i === 0 || s === nextSeat(seats[i - 1]))
    // Two columns are North/South only – "W  E" inside the N/W/E/S box is not an auction.
    if (seats.length === 2 ? !(seats.includes('N') && seats.includes('S')) : !clockwise) continue
    const cols = heads.map((x) => ({ seat: x.seat!, cx: (x.wd.x0 + x.wd.x1) / 2 }))
    // The header words themselves: the OCR's line may also hold a taller hand line beside the table.
    // One word may be read too tall ("| SOUTH" with scan noise) or too short (an italic "w"):
    // the median of several (the lower one of four), the shorter of two.
    const hs = heads.map((x) => x.wd.y1 - x.wd.y0).sort((a, b) => a - b)
    const lh = hs[(hs.length - 1) >> 1]
    const headBottom = Math.max(...heads.map((x) => x.wd.y1))
    const spacing = (cols[cols.length - 1].cx - cols[0].cx) / (cols.length - 1)
    const colBox = (i: number) => ({ x0: cols[i].cx - spacing / 2, x1: cols[i].cx + spacing / 2 })
    // The table often sits beside the compass box: its ink is not the table's.
    const beside = !!compass && compass.y1 > headBottom && compass.y0 < headBottom + lh * 4
    const left = Math.max(colBox(0).x0, beside && compass!.x1 < cols[0].cx ? compass!.x1 + 2 : 0)
    const right = Math.min(colBox(cols.length - 1).x1, beside && compass!.x0 > cols[cols.length - 1].cx ? compass!.x0 - 2 : p.w)

    // Rows: runs of ink below the header, until a big gap or the question text.
    // Auction words ("Pass", "All pass", "NT") don't make a line prose: "6♠ Pass Pass Pass" is a row.
    const prosey = (x: Line) => {
      const inDiagram = (wd: Word) => diagram.some((b) => wd.x0 < b.x1 && wd.x1 > b.x0 && wd.y0 < b.y1 && wd.y1 > b.y0)
      const words = x.words.filter((wd) => !inDiagram(wd) && !/^(pass|all|double|dbl|redouble|nt)$/i.test(wd.t))
      return words.length >= 5 && wordy({ ...x, words })
    }
    const proseTop = Math.min(p.h, ...lines.filter((x) => x.y0 > l.y1 && prosey(x)).map((x) => x.y0))
    const rowsY: [number, number][] = []
    let start = -1
    let blank = 0
    const scanTop = Math.ceil(headBottom + lh * 0.15)
    for (let y = scanTop; y < proseTop; y++) {
      let n = 0
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(p.w, right) && n < 2; x++) n += p.ink[y * p.w + x]
      if (n >= 2) {
        if (start < 0) start = y
        blank = 0
      } else if (start >= 0) {
        if (++blank >= lh * 0.12) {
          if (y - blank - start > lh * 0.15) rowsY.push([start, y - blank + 1])
          start = -1
        }
      } else if (++blank > lh * 2.5) break
    }
    if (start >= 0) rowsY.push([start, proseTop])
    // A thin run right at the top is the header's own ink (its word boxes can be tight), not a row.
    if (rowsY.length && rowsY[0][0] <= scanTop + 1 && rowsY[0][1] - rowsY[0][0] < lh * 0.3) rowsY.shift()
    // Merge slivers (a dash's row is thin, superscripts stick out) into rows about a line high.
    const rows: [number, number][] = []
    for (const r of rowsY) {
      const last = rows[rows.length - 1]
      if (last && r[0] - last[1] < lh * 0.35 && r[1] - last[0] < lh * 1.4) last[1] = r[1]
      else rows.push([...r])
    }
    // Rows set close together touch (no blank line between them): cut a tall run into even rows.
    for (let i = rows.length - 1; i >= 0; i--) {
      const [a, b] = rows[i]
      const n = Math.round((b - a) / (lh * 1.5))
      if (n >= 2) rows.splice(i, 1, ...Array.from({ length: n }, (_, k): [number, number] => [a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n]))
    }

    const grid: (string | null)[][] = []
    let end = headBottom
    for (const [y0, y1] of rows) {
      const row: (string | null)[] = []
      for (let i = 0; i < cols.length; i++)
        row.push(await readCell(p, { x0: Math.max(colBox(i).x0, left), x1: Math.min(colBox(i).x1, right), y0, y1 }, lh, templates, w))
      if (row.every((c) => c === null || c === '?')) {
        if (grid.length) break
        continue // a sliver under the header (the compass box's letter, a footnote mark)
      }
      grid.push(row)
      end = y1
      if (row.includes('END')) break
    }
    if (!grid.length) continue

    const read = auctionFromGrid(
      cols.map((c) => c.seat),
      grid,
      dealer,
    )
    if (!read) continue
    return { dealerGuess: read.dealer, calls: read.calls, box: { x0: left, y0: l.y0, x1: right, y1: end } }
  }
  return null
}

/**
 * The calls of an auction table read cell by cell (columns' seats in order, rows of cells as readCell
 * returns them), from the dealer on, ending with three passes. null = no bid in it.
 */
export function auctionFromGrid(seats: Seat[], grid: (string | null)[][], dealer: Seat | null): { dealer: Seat; calls: string[] } | null {
  // Walk the table clockwise; seats without a column passed throughout.
  const seq: { seat: Seat; call: string | null }[] = []
  let seat = seats[0]
  for (const row of grid)
    for (let k = 0; k < 4; k++, seat = nextSeat(seat)) {
      const ci = seats.indexOf(seat)
      seq.push({ seat, call: ci < 0 ? 'P' : row[ci] })
    }
  // A dash is a pass – unless passes are written out ("Pass"): then dashes before the first call
  // mark seats that haven't spoken yet (the dealer is later in the row).
  const written = grid.some((row) => row.includes('P'))
  let opened = false
  for (const x of seq) {
    if (x.call === '-') x.call = written && !opened ? null : 'P'
    else if (x.call) opened = true
  }
  // Cells before the dealer are placeholders ("—" before the dealer's first call).
  let first = 0
  if (dealer) first = Math.max(0, seq.findIndex((x) => x.seat === dealer))
  else while (first < seq.length && seq[first].call === null) first++
  const calls: string[] = []
  for (const x of seq.slice(first)) {
    if (x.call === 'END') break
    if (x.call === null) {
      if (calls.some((c) => /^[1-7]/.test(c))) break // an empty cell after the bidding ends it
      continue
    }
    calls.push(x.call)
  }
  while (calls.length && calls[calls.length - 1] === 'P') calls.pop()
  if (!calls.some((c) => /^[1-7]/.test(c))) return null
  calls.push('P', 'P', 'P')
  return { dealer: seq[first]?.seat ?? seats[0], calls }
}

/** One auction cell → 'P' 'X' 'XX' '3N' '1S'; '-' a dash; '?' unreadable; 'END' for "all pass"; null if empty. */
async function readCell(p: Page, cell: Box, lh: number, templates: Templates, w: Workers): Promise<string | null> {
  // A mark high in the cell is a footnote mark or the row above's ink, not a call ("2♣¹", "1NT²").
  const reachesMiddle = ([a, b]: [number, number]) => {
    for (let y = Math.ceil(cell.y0 + (cell.y1 - cell.y0) * 0.4); y < cell.y1; y++)
      for (let x = a; x < b; x++) if (p.ink[y * p.w + x]) return true
    return false
  }
  const bl = blobs(p, cell, Math.max(2, lh * 0.08)).filter(reachesMiddle)
  // Ink cut at the cell's left edge spills over from the column before ("pass" written long).
  if (bl.length > 1 && bl[0][0] <= Math.max(0, Math.ceil(cell.x0))) bl.shift()
  // So does the footnote mark of the call before ("1NT¹ | 2♣"): smaller than any call's level.
  const tall = ([a, b]: [number, number]) => {
    const i = inkIn(p, a, b, { ...cell, y0: Math.floor(cell.y0), y1: Math.ceil(cell.y1) })
    return i ? i.y1 - i.y0 : 0
  }
  if (bl.length > 2 && tall(bl[0]) < Math.max(...bl.slice(1).map(tall)) * 0.62) bl.shift()
  if (!bl.length) return null
  // Trim the cell to its ink.
  const x0 = bl[0][0]
  const x1 = bl[bl.length - 1][1]
  let y0 = cell.y1
  let y1 = cell.y0
  for (let y = Math.floor(cell.y0); y < cell.y1; y++)
    for (let x = x0; x < x1; x++)
      if (p.ink[y * p.w + x]) {
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y + 1)
        break
      }
  if (y1 - y0 < lh * 0.3) return '-' // a dash
  const r = await w.page.recognize(p.canvas, { rectangle: rect(p, x0 - 6, y0 - 6, x1 - x0 + 12, y1 - y0 + 12) })
  const t = r.data.text.replace(/[()¹²³*:]/g, ' ').trim()
  if (/all|throughout|^[il1|]{1,2}\s*pass|^al[^a-z]*$/i.test(t)) return 'END' // "ll pass": the A is cut off; "Al'|": a worn l
  if (/^pass/i.test(t)) return 'P'
  if (/^[—–_\-=~]+$/.test(t.replace(/\s/g, ''))) return '-'
  if (/^r(e)?dbl|^redoub/i.test(t)) return 'XX'
  if (/^dbl|^dble|^doub|^x$/i.test(t)) return 'X'
  // Level: the first blob, read as a single digit 1-7. A blob as wide as it is high is the level
  // touching its symbol ("2♣" in one piece): read a digit's width of it first.
  const h = y1 - y0
  const bw = bl[0][1] - bl[0][0]
  let dt = ''
  for (const width of bw > h * 0.9 ? [h * 0.5, h * 0.65, bw] : [bw]) {
    dt = (await w.digits.recognize(p.canvas, { rectangle: rect(p, bl[0][0] - 4, y0 - 6, width + 8, h + 12) })).data.text
    if (/[1-7]/.test(dt)) break
  }
  // Nothing read: the level alone, without the height a footnote mark adds ("2♦²").
  const lone = inkIn(p, bl[0][0], bl[0][1], { x0, x1, y0, y1 })
  if (!/[1-7]/.test(dt) && lone && bw <= h * 0.9)
    dt = (await w.digits.recognize(p.canvas, { rectangle: rect(p, lone.x0 - 12, lone.y0 - 12, bw + 24, lone.y1 - lone.y0 + 24) })).data.text
  // Letters the page pass reads for a digit: "I" for 1, "S" for 5 ("Sé" = 5♣).
  const level = /[1-7]/.exec(dt)?.[0] ?? (/^[1-7]/.test(t) ? t[0] : /^[Il|]/.test(t) ? '1' : /^S/i.test(t) ? '5' : bw < h * 0.32 && bl.length > 1 ? '1' : null) // (only a 1 is that narrow)
  if (!level) return '?'
  if (/^\S*\s*N\s*T/i.test(t)) return level + 'N'
  // After a level, a mark is all but surely a symbol: the best matching suit is enough.
  const suit = cellSuit(p, bl, y0, y1, templates)
  if (suit && suit.score > 0.3) return level + 'SHDC'[suit.suit]
  return /N/.test(t) ? level + 'N' : '?'
}

/**
 * The suit symbol after the level in an auction cell. Footnote marks ("2♣²") sit high: alone they
 * are dropped, touching the symbol they are cut off. A symbol that touches its level ("2♠" as one
 * glyph) is found by trying where to cut. The best matching cut wins.
 */
function cellSuit(p: Page, bl: [number, number][], y0: number, y1: number, templates: Templates) {
  const h = y1 - y0
  const low = Math.ceil(y0 + h * 0.55)
  const reachesLow = (x: number) => {
    for (let y = low; y < y1; y++) if (p.ink[y * p.w + x]) return true
    return false
  }
  const glyphs = bl.filter(([a, b]) => {
    for (let x = a; x < b; x++) if (reachesLow(x)) return true
    return false
  })
  if (!glyphs.length) return null
  const ends = (a: number, b: number) => {
    let e = b
    while (e > a && !reachesLow(e - 1)) e--
    return e < b ? [b, e] : [b]
  }
  // The symbol follows the level; a stray mark before the level would shift it by one, so the
  // next two marks are tried and the best match wins.
  const spans: [number, number, number[]][] = []
  if (glyphs.length >= 2) for (const [a, b] of glyphs.slice(1, 3)) spans.push([a, b, [a]])
  else {
    const [a, b] = glyphs[0]
    const starts: number[] = []
    if (b - a >= h * 1.1) for (let k = 0.4; k <= 0.85; k += 0.05) starts.push(Math.round(a + h * k))
    spans.push([a, b, starts])
  }
  // The row may be cut just under the thin tip of a symbol – and a ♠ without its tip looks like a ♣.
  const topOf = (a: number, b: number) => {
    let y = y0
    while (y > 0 && y > y0 - h * 0.3 && p.ink.subarray((y - 1) * p.w + a, (y - 1) * p.w + b).includes(1)) y--
    return y
  }
  let best: { suit: number; score: number } | null = null
  for (const [, b, starts] of spans)
    for (const x0 of starts)
      for (const x1 of ends(x0, b)) {
        const s = x1 - x0 >= 3 ? classifySuit(p, { x0, x1, y0: topOf(x0, x1), y1 }, templates) : null
        if (s && (!best || s.score > best.score)) best = s
      }
  return best
}

// ---------- text ----------

const META =
  /vulnerable|vul\.|dealer|contract:|pass throughout|game all|love all|rubber bridge|imp scoring|match-?point|n-s game|e-w game|^\(?\d+\)?$/i

const NUM: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7' }
const STRAIN: Record<string, string> = { no: 'N', spade: 'S', heart: 'H', diamond: 'D', club: 'C' }
const RANKWORD: Record<string, string> = {
  ace: 'A', king: 'K', queen: 'Q', knave: 'J', jack: 'J', ten: 'T', nine: '9', eight: '8', seven: '7', six: '6', five: '5', four: '4', three: '3', two: '2', deuce: '2', // prettier-ignore
}
const SUITWORD: Record<string, string> = { spade: 'S', heart: 'H', diamond: 'D', club: 'C' }

function readVul(text: string): Vul | null {
  if (/neither side|love all|none vul/i.test(text)) return 'none'
  if (/game all|both (sides )?vul|all vul/i.test(text)) return 'all'
  if (/\bN[-/]?S\b[^\n]*(vul|game)|north[- ]south vul/i.test(text)) return 'ns'
  if (/\bE[-/]?W\b[^\n]*(vul|game)|east[- ]west vul/i.test(text)) return 'ew'
  return null
}

export function readContractText(text: string): { contract: string; declarer: Seat | null } | null {
  const c = /contract:?\s*([1-7])\s*(NT|N|[♠♥♦♣])\s*(XX|X|dbl)?/i.exec(text)
  if (c) {
    const st = c[2].toUpperCase().startsWith('N') ? 'N' : 'SHDC'[SUITS.indexOf(c[2] as (typeof SUITS)[number])]
    return { contract: c[1] + st + (c[3] ? (c[3].toUpperCase() === 'XX' ? 'XX' : 'X') : ''), declarer: null }
  }
  const m =
    /(doubled )?contract (?:is|of) (one|two|three|four|five|six|seven) (no|spade|heart|diamond|club)/i.exec(text) ??
    /(doubled )?(one|two|three|four|five|six|seven) (no|spade|heart|diamond|club)s?(?: trumps?)? contract/i.exec(text)
  // "South's spade slam", "a grand slam in hearts".
  const slam = m ? null : /(doubled )?(?:(grand|small) )?(?:(no|spade|heart|diamond|club)s?(?: trumps?)? slam|slam in (no|spade|heart|diamond|club))/i.exec(text)
  if (!m && !slam) return null
  const who = /\b(North|South|East|West)['’]s\b[^.]*(contract|slam)/i.exec(text)
  return {
    contract: m
      ? NUM[m[2].toLowerCase()] + STRAIN[m[3].toLowerCase()] + (m[1] ? 'X' : '')
      : (slam![2]?.toLowerCase() === 'grand' ? '7' : '6') + STRAIN[(slam![3] ?? slam![4]).toLowerCase()] + (slam![1] ? 'X' : ''),
    declarer: who ? (who[1][0] as Seat) : /\byour\b[^.]*(contract|slam)/i.test(text) ? 'S' : null,
  }
}

const CARD = String.raw`([♠♥♦♣])\s?(10|[AKQJ2-9])\b`
const WORDCARD = String.raw`(ace|king|queen|knave|jack|ten|nine|eight|seven|six|five|four|three|two|deuce) of (spade|heart|diamond|club)s?\b`
const LEADVERB = String.raw`\b(?:leads?|led|leading|tries|try|opens?|starts?)\s+(?:with\s+|off\s+|of\s+)?(?:the\s+)?(?:singleton\s+)?`
/** Suit first: "the diamond four". */
const SUITRANK = String.raw`(spade|heart|diamond|club) (ace|king|queen|knave|jack|ten|nine|eight|seven|six|five|four|three|two|deuce)\b`
/** Stated outright ("♠Q led", "Opening lead: ♥J"), then said in the text ("West leads the ♣10", "the ♦K lead"). */
const LEAD_LABEL = [new RegExp(CARD + String.raw`\s*(?:is\s+|was\s+)?led\b`, 'i'), new RegExp(String.raw`opening lead:?\s*(?:is\s+)?(?:the\s+)?` + CARD, 'i')]
const LEAD_TEXT: [RegExp, 'sym' | 'word' | 'suitword'][] = [
  [new RegExp(LEADVERB + CARD, 'gi'), 'sym'],
  [new RegExp(LEADVERB + WORDCARD, 'gi'), 'word'],
  [new RegExp(LEADVERB + SUITRANK, 'gi'), 'suitword'],
  // "leads the ace and another spade".
  [new RegExp(LEADVERB + WORDCARD.replace(' of ', ' and another '), 'gi'), 'word'],
  [new RegExp(String.raw`\bthe\s+` + CARD + String.raw`\s*lead\b`, 'gi'), 'sym'],
  [new RegExp(String.raw`\bthe\s+` + WORDCARD + String.raw`\s*(?:is\s+|was\s+)?led\b`, 'gi'), 'word'],
]

const symCard = (suit: string, rank: string) => 'SHDC'[SUITS.indexOf(suit as (typeof SUITS)[number])] + (rank === '10' ? 'T' : rank.toUpperCase())
const wordCard = (rank: string, suit: string) => SUITWORD[suit.toLowerCase()] + RANKWORD[rank.toLowerCase()]

/** The opening lead in a question's text ('HQ'), '' = none found. The first lead mentioned wins. */
export function readLead(text: string): string {
  for (const re of LEAD_LABEL) {
    const m = re.exec(text)
    if (m) return symCard(m[1], m[2])
  }
  let best: { at: number; card: string } | null = null
  for (const [re, kind] of LEAD_TEXT) {
    re.lastIndex = 0
    const m = re.exec(text)
    if (m && (!best || m.index < best.at))
      best = {
        at: m.index,
        card: kind === 'sym' ? symCard(m[1], m[2]) : kind === 'word' ? wordCard(m[1], m[2]) : wordCard(m[2], m[1]),
      }
  }
  return best?.card ?? ''
}

/** Ink bounding box inside a column range of a word (null = no ink). */
function inkIn(p: Page, x0: number, x1: number, w: Box): Box | null {
  let y0 = w.y1, y1 = w.y0, a = x1, b = x0 // prettier-ignore
  for (let y = Math.max(0, w.y0); y < Math.min(p.h, w.y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(p.w, x1); x++)
      if (p.ink[y * p.w + x]) {
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y + 1)
        a = Math.min(a, x)
        b = Math.max(b, x + 1)
      }
  return y1 > y0 ? { x0: a, x1: b, y0, y1 } : null
}

/**
 * The suit symbol at the start (or end) of a word: its first (last) glyph, judged against this
 * image's own suit symbols. Glyphs that touch are cut at a symbol's usual width (about its height).
 * Tiny marks (punctuation) are ignored.
 */
function suitAt(p: Page, w: Word, templates: Templates, end: 'start' | 'end', min: number): number | null {
  const h = w.y1 - w.y0
  const marks = blobs(p, w, Math.max(2, h * 0.08))
    .map(([a, b]) => inkIn(p, a, b, w))
    .filter((b): b is Box => !!b)
  const tall = Math.max(0, ...marks.map((b) => b.y1 - b.y0))
  const glyphs = marks.filter((b) => b.y1 - b.y0 >= tall * 0.5)
  if (!glyphs.length) return null
  let g = end === 'start' ? glyphs[0] : glyphs[glyphs.length - 1]
  const gh = g.y1 - g.y0
  // One glyph for the whole word: symbol and rank touch.
  if (glyphs.length === 1 && g.x1 - g.x0 > gh * 1.4)
    g = end === 'start' ? { ...g, x1: g.x0 + gh * 0.95 } : { ...g, x0: g.x1 - gh * 0.95 }
  const s = classifySuit(p, g, templates)
  return s && s.score > min ? s.suit : null
}

/** Ranks the OCR often reads wrong right after a symbol ("&]" = ♣J). */
const RANK_FIX: Record<string, string> = { ']': 'J', '}': 'J', '|': 'J', l: '1', O: 'Q', o: '9' }

/**
 * Replace suit symbols that the OCR read as junk with ♠♥♦♣, judging the glyph against the suit
 * symbols of this image's own hands:
 *  "the & 8" – a short non-word before a rank;  "&8", "$9", "¥8", "YK", "OJ", "&]" – symbol glued to a rank;
 *  "36", "64", "4&" – a level glued to its symbol (a bid or contract: 3♦, 6♠);  "4 ©" – a level, then its symbol.
 * A letter or digit standing for the symbol needs a close match; a junk character next to a rank or
 * level can hardly be anything but a symbol, so there the best matching suit is enough.
 */
function fixSymbols(p: Page, words: Word[], templates: Templates): string {
  if (!templates.every((t) => t.length)) return words.map((w) => w.t).join(' ')
  const plain = /^(a|i|of|to|on|in|is|at|as|an|by|he|it|no|or|so|if|up|we|do|be|me|my|us)$/i
  const strict = (s: string) => (/^[A-Za-z0-9]+$/.test(s) ? 0.7 : 0.3)
  // Dashes, slashes, quotes and the like are never symbols ("4 - 3", "3/4").
  const notSymbol = /^[-–—/+=:;'"‘’“”().,!?]+$/
  const ws = words.map((w, i) => {
    const t = w.t
    // A split ("4-3", "4-5-2-2") or a word in brackets ("(so") holds no symbol.
    if (/^\W*\d(?:[-–—]\d)+\W*$/.test(t) || /^\([a-z]{2,}$/.test(t)) return t
    const next = words[i + 1]?.t ?? ''
    // A short non-word right before a rank ("the & 8", "the 4 K", "the ? 4").
    if (t.length <= 3 && !plain.test(t) && (t === '?' || !notSymbol.test(t)) && !/^[A-Za-z]{2,}$/.test(t) && /^(10|[AKQJ2-9])\b/.test(next)) {
      const s = suitAt(p, w, templates, 'start', strict(t))
      if (s !== null) return SUITS[s]
    }
    // A level, then its symbol as a separate junk mark: "4 ©" (4♥ in an auction or "doubled 3 ©").
    const prev = words[i - 1]?.t ?? ''
    const mark = /^([^A-Za-z0-9\s]{1,2})([.,;:?!)'’]*)$/.exec(t)
    if (mark && !notSymbol.test(mark[1]) && /^[1-7]$/.test(prev)) {
      const s = suitAt(p, w, templates, 'start', 0.3)
      if (s !== null) return SUITS[s] + mark[2]
    }
    // Symbol glued to its rank: "&8", "$9", "¥8", "YK", "OJ", "&]".
    const glued = /^([^\s]{1,2}?)(10|[AKQJ2-9\]}|lOo])([.,;:?!)]*)$/u.exec(t)
    if (glued && !plain.test(t) && !notSymbol.test(glued[1]) && !/^[A-Za-z]{3,}/.test(t) && !/^\d+$/.test(t)) {
      const s = suitAt(p, w, templates, 'start', strict(glued[1]))
      if (s !== null) return SUITS[s] + (RANK_FIX[glued[2]] ?? glued[2]).replace(/^1$/, '10') + glued[3]
    }
    // A level glued to its symbol: "36" = 3♦, "64" = 6♠, "4&" = 4♣ (not before NT/notrump).
    const bid = /^([1-7])([^\s]{1,2}?)([.,;:?!)]*)$/u.exec(t)
    if (bid && bid[2] !== '0' && !notSymbol.test(bid[2]) && !/^N/i.test(next)) {
      const s = suitAt(p, w, templates, 'end', strict(bid[2]))
      if (s !== null) return bid[1] + SUITS[s] + bid[3]
    }
    return t
  })
  // Not symbols: "¥ou" is "You"; "*‘" is an opening quote.
  return ws
    .join(' ')
    .replace(/¥(?=ou\b)/g, 'Y')
    .replace(/\bvou(?=r?\b)/g, 'you')
    .replace(/\*(?=[‘'"“])/g, '')
}

// ---------- public ----------

interface Workers {
  page: Worker
  digits: Worker
}

export interface Ocr {
  /** Read one question (its images in order; hands from the first image that has any). */
  read: (images: Blob[]) => Promise<Board>
  terminate: () => Promise<void>
}

export async function createOcr(): Promise<Ocr> {
  const [page, ranks, digits] = await Promise.all([createWorker('eng'), createWorker('eng'), createWorker('eng')])
  await digits.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_CHAR, tessedit_char_whitelist: '1234567' })
  await ranks.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: 'AKQJ1098765432-',
  })

  async function readLines(canvas: HTMLCanvasElement) {
    const { data } = await page.recognize(canvas, {}, { blocks: true })
    const lines: Line[] = []
    for (const b of data.blocks ?? [])
      for (const para of b.paragraphs)
        for (const l of para.lines)
          lines.push({
            t: l.text.trim(),
            ...l.bbox,
            words: l.words.map((w) => ({ t: w.text, ...w.bbox })),
          })
    return lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  }

  /**
   * The page's words found one by one, hands and compass wiped out: the header of a small auction table
   * set close to its rows is lost when the page is read as running text.
   */
  async function readLoose(p: Page, wipe: Box[]) {
    const canvas = document.createElement('canvas')
    canvas.width = p.w
    canvas.height = p.h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(p.canvas, 0, 0)
    ctx.fillStyle = '#fff'
    for (const b of wipe) ctx.fillRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8)
    await page.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
    const words = (await readLines(canvas)).flatMap((l) => l.words)
    await page.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    const rows: Word[][] = []
    for (const w of words.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
      const row = rows.find((r) => Math.abs(r[0].y0 + r[0].y1 - w.y0 - w.y1) < r[0].y1 - r[0].y0)
      if (row) row.push(w)
      else rows.push([w])
    }
    return rows.map((r): Line => {
      const ws = r.sort((a, b) => a.x0 - b.x0)
      const box = { x0: ws[0].x0, x1: Math.max(...ws.map((w) => w.x1)), y0: Math.min(...ws.map((w) => w.y0)), y1: Math.max(...ws.map((w) => w.y1)) }
      return { t: ws.map((w) => w.t).join(' '), ...box, words: ws }
    })
  }

  async function readImage(blob: Blob) {
    const p = await prepare(blob)
    const lines = await readLines(p.canvas)
    const hands = await findHands(p, splitTall(p, segments(lines)), ranks)
    if (hands.length) hands.push(...(await findMoreHands(p, hands, ranks)))
    const templates: Templates = [[], [], [], []]
    for (const h of hands)
      h.glyphs.forEach((g, i) => {
        const s = shape(p, g)
        if (s) templates[i].push(s)
      })
    return { p, lines, hands, templates: goodTemplates(templates), cut: columnCut(p, lines) }
  }

  async function read(images: Blob[]): Promise<Board> {
    const board = emptyBoard()
    board.source = 'ocr'
    const texts: string[] = []
    // Lines anywhere on the page that mention the lead – it's often printed beside the diagram ("♠Q led").
    const leadLines: string[] = []
    let textContract: ReturnType<typeof readContractText> = null
    // The diagram's column first, then the story's; its own lines under the diagram are only footnotes.
    let symbols: Templates | null = null
    const queue = images.map((img) => ({ img, part: 'all' as 'all' | 'diagram' | 'story' }))
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { img, part } = next
      const { p, lines, hands, templates: own, cut } = await readImage(img)
      if (cut && part === 'all') {
        queue.unshift({ img: await crop(img, cut, Infinity), part: 'diagram' }, { img: await crop(img, 0, cut), part: 'story' })
        continue
      }
      // Text apart from its diagram: the suit symbols are judged by the diagram's.
      if (hands.length) symbols = own
      const templates = symbols ?? own
      const allText = lines.map((l) => l.t).join('\n')
      board.dealer ??= (/dealer:?\s*(north|south|east|west)/i.exec(allText)?.[1][0].toUpperCase() as Seat) ?? null
      board.vul ??= readVul(allText)

      const compass = findCompass(p)
      const seated = seatHands(hands, compass, seatLabels(lines))
      if (!Object.keys(board.hands).length)
        for (const s of SEATS) if (seated[s]) board.hands[s] = seated[s]!.holdings

      const used = [...hands.map((h) => h.box)]
      if (!board.auction.length) {
        const wipe = [...hands.map((h) => h.box), ...(compass ? [compass] : [])]
        const read = (from: Line[]) => readAuction(p, from, templates, board.dealer, { page, digits }, compass, wipe)
        const auction = (await read(lines)) ?? (hands.length ? await read(await readLoose(p, wipe)) : null)
        if (auction) {
          board.auction = auction.calls
          board.dealer ??= auction.dealerGuess
          used.push(auction.box)
        }
      }

      // Question text: lines below the diagram that aren't diagram info.
      const bottom = Math.max(0, ...used.map((b) => b.y1))
      const prose = lines.filter((l) => l.y0 > bottom && !META.test(l.t) && l.words.length && (part === 'story' || wordy(l)))
      let text = ''
      for (const l of prose) {
        const s = fixSymbols(p, l.words, templates)
        text = text.endsWith('-') ? text.slice(0, -1) + s : text ? text + ' ' + s : s
      }
      if (text && part !== 'diagram') texts.push(text)
      for (const l of lines) {
        if (prose.includes(l) || !/\blead|\bled\b|\bstarts?\b|\btry\b|\btries\b/i.test(l.t)) continue
        // With the line under it in the same column: the card may wrap ("you lead the / ♣Q").
        const under = lines
          .filter((x) => x.y0 > (l.y0 + l.y1) / 2 && x.y0 < l.y1 + (l.y1 - l.y0) && x.x0 < l.x1 && x.x1 > l.x0)
          .sort((a, b) => a.y0 - b.y0)[0]
        // Words inside the diagram aren't part of it: the OCR runs text beside a hand into the hand's line.
        const outside = (w: Word) => !used.some((b) => w.x0 < b.x1 && w.x1 > b.x0 && w.y0 < b.y1 && w.y1 > b.y0)
        leadLines.push(
          [l, under]
            .filter(Boolean)
            .map((x) => fixSymbols(p, x!.words.filter(outside), templates))
            .join(' '),
        )
      }
      textContract ??= readContractText(allText) ?? readContractText(text)
    }
    board.text = texts.join('\n\n')
    // The contract the text names ends the auction: what was read after it is stray ink ("All pass" cut in two).
    const end = textContract ? board.auction.lastIndexOf(textContract.contract.slice(0, 2)) : -1
    if (end >= 0 && board.auction.slice(end + 1).some((c) => !/^(P|X|XX)$/.test(c))) board.auction = [...board.auction.slice(0, end + 1), 'P', 'P', 'P']
    const fromAuction =
      board.dealer && board.auction.length && !board.auction.includes('?')
        ? contractFromAuction(board.dealer, board.auction)
        : null
    // The text names the contract outright; an auction read in part (a row lost) ends lower.
    const c = textContract && fromAuction?.contract.slice(0, 2) !== textContract.contract.slice(0, 2) ? textContract : fromAuction
    if (c) {
      board.contract = c.contract
      board.declarer = c.declarer
    }
    if (board.contract && !board.declarer) board.declarer = 'S'
    // The card has to be the leader's, when that hand is shown (and in no other hand).
    const leader = board.declarer && nextSeat(board.declarer)
    const canLead = (c: string) => {
      const at = SEATS.find((s) => board.hands[s]?.['SHDC'.indexOf(c[0])]?.includes(c[1]))
      return !leader || (at ? at === leader : !board.hands[leader])
    }
    board.lead = [readLead(leadLines.join('\n')), readLead(board.text)].find((c) => c && canLead(c)) ?? ''
    return board
  }

  return { read, terminate: async () => void (await Promise.all([page.terminate(), ranks.terminate(), digits.terminate()])) }
}
