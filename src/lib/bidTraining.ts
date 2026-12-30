/**
 * Bidding training: reads the coach's "Bidding Trainer" HTML file into questions, and checks them.
 * The file's hands are a JavaScript array (`const DEFAULT_HANDS = [...]`). It is parsed as data and never run.
 */
import { SEATS, handSize, parseCall, parseHolding, seatName, showCall, type Seat, type Vul } from './board'
import { isLegalCall } from './bidding'

/** What the player sees before answering (questions.bidding). */
export interface BidQuestion {
  title: string
  /** ♠♥♦♣; '' = void. */
  hand: string[]
  dealer: Seat
  vul: Vul | null
  /** e.g. 'Matchpoints'. */
  scoring: string
  /** From the dealer up to the player's turn. */
  calls: string[]
  /** Meanings of calls, e.g. '1NT = 14-16'. */
  note: string
  /** Problems found in the file that the data itself no longer shows; cleared when the coach saves the hand. */
  issues?: string[]
}

export interface BidMark {
  call: string
  marks: number
  /** Experts who chose it. */
  panel: number
  /** Percent of the contest's entrants. */
  entrants: number
}

/** Shown after answering (question_solutions.bidding). */
export interface BidSolution {
  marks: BidMark[]
  average: number | null
  summary: string
  comments: [who: string, text: string][]
}

// ---- the file ----

/** One JavaScript literal (object, array, string, number…) starting at `i`. Throws on anything else. */
export function parseLiteral(src: string, i: number): unknown {
  const fail = (): never => {
    throw new Error(`תו לא צפוי בשורה ${src.slice(0, i).split('\n').length}`)
  }
  const space = () => {
    const m = /^(\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/.exec(src.slice(i, i + 2000))
    if (m) i += m[0].length
  }
  const string = () => {
    const quote = src[i++]
    let out = ''
    while (src[i] !== quote) {
      if (i >= src.length) fail()
      if (src[i] !== '\\') out += src[i++]
      else {
        const e = src[i + 1]
        const hex = /^u([0-9a-f]{4})|^x([0-9a-f]{2})/i.exec(src.slice(i + 1, i + 6))
        if (hex) out += String.fromCharCode(parseInt(hex[1] ?? hex[2], 16))
        else out += ({ n: '\n', t: '\t', r: '', '\n': '' } as Record<string, string>)[e] ?? e
        i += hex ? 1 + hex[0].length : 2
      }
    }
    i++
    return out
  }
  const value = (): unknown => {
    space()
    const c = src[i]
    if (c === '"' || c === "'" || c === '`') return string()
    if (c === '[' || c === '{') {
      const close = c === '[' ? ']' : '}'
      const list: unknown[] = []
      const entries: [string, unknown][] = []
      i++
      for (space(); src[i] !== close; space()) {
        if (c === '[') list.push(value())
        else {
          const word = /^[\w$]+/.exec(src.slice(i, i + 100))?.[0]
          if (word) i += word.length
          else if (src[i] !== '"' && src[i] !== "'") fail()
          const key = word ?? string()
          space()
          if (src[i] !== ':') fail()
          i++
          entries.push([key, value()])
        }
        space()
        if (src[i] === ',') i++
        else if (src[i] !== close) fail()
      }
      i++
      return c === '[' ? list : Object.fromEntries(entries)
    }
    const word = /^(-?\d+(\.\d+)?|true|false|null)\b/.exec(src.slice(i, i + 40))?.[0]
    if (!word) return fail()
    i += word.length
    return JSON.parse(word)
  }
  return value()
}

type Raw = Record<string, unknown>
const isHands = (v: unknown): v is Raw[] =>
  Array.isArray(v) && v.length > 0 && v.every((h) => h && typeof h === 'object' && 'hand' in h && 'marks' in h)

function findHands(html: string): Raw[] {
  let error = ''
  for (const m of html.matchAll(/=\s*(?=\[\s*\{)/g)) {
    try {
      const v = parseLiteral(html, m.index + m[0].length)
      if (isHands(v)) return v
    } catch (e) {
      if (/DEFAULT_HANDS\s*$/.test(html.slice(0, m.index))) error = ` (${(e as Error).message})`
    }
  }
  throw new Error('לא מצאתי בקובץ שאלות הכרזה' + error)
}

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')
const number = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const seatOf = (s: string) => SEATS.find((x) => x === s.trim()[0]?.toUpperCase()) ?? null

export function parseVul(meta: string): Vul | null {
  const m = /\b(EW|E-W|NS|N-S|both|all|none|no(?:body)?|neither)\s+vul/i.exec(meta)?.[1].toUpperCase().replace('-', '')
  if (!m) return null
  return m === 'EW' ? 'ew' : m === 'NS' ? 'ns' : m === 'BOTH' || m === 'ALL' ? 'all' : 'none'
}

/** A hand as the file wrote it, when it can't be read as valid holdings: kept so the coach can fix it. */
const holding = (v: unknown) => parseHolding(text(v)) ?? text(v).toUpperCase().replace(/10/g, 'T').replace(/[^AKQJT2-9]/g, '')

function readHand(h: Raw, n: number): { q: BidQuestion; s: BidSolution } {
  const title = text(h.title) || `יד ${n}`
  const fail = (what: string): never => {
    throw new Error(`${title}: ${what}`)
  }
  const meta = text(h.meta)
  const issues: string[] = []
  const cards = (h.hand ?? {}) as Raw

  // The auction table, row by row, up to the "?".
  const header = (Array.isArray(h.auctionHeader) ? h.auctionHeader : ['West', 'North', 'East', 'South']).map((x) => seatOf(text(x)))
  const cells = (Array.isArray(h.auctionRows) ? h.auctionRows : []).flatMap((r) => (Array.isArray(r) ? r.map(text) : []))
  const end = cells.indexOf('?')
  if (end < 0) fail('אין "?" בטבלת ההכרזה')
  const start = cells.findIndex((c) => c && !/^[-–—]$/.test(c))
  const dealer = header[start % 4] ?? fail('כותרת טבלת ההכרזה לא ברורה')
  const calls = cells.slice(start, end).map((c) => parseCall(c) ?? fail(`הכרזה לא מוכרת: "${c}"`))
  const said = seatOf(/dealer\s*:?\s*([a-z])/i.exec(meta)?.[1] ?? '')
  if (said && said !== dealer) issues.push(`בכותרת כתוב שהמחלק הוא ${seatName[said]}, אבל לפי טבלת ההכרזה הפותח הוא ${seatName[dealer]}`)

  const marks = (Array.isArray(h.marks) ? (h.marks as Raw[]) : []).map((m) => ({
    call: parseCall(text(m.call)) ?? fail(`הכרזה לא מוכרת בטבלת הניקוד: "${text(m.call)}"`),
    marks: Math.round(number(m.marks)),
    panel: number(m.panel),
    entrants: number(m.entrants),
  }))
  if (!marks.length) fail('אין טבלת ניקוד')

  return {
    q: {
      title,
      hand: ['S', 'H', 'D', 'C'].map((s) => holding(cards[s])),
      dealer,
      vul: parseVul(meta),
      scoring: /matchpoints|imps/i.exec(meta)?.[0] ?? '',
      calls,
      note: text(h.note),
      ...(issues.length ? { issues } : {}),
    },
    s: {
      marks,
      average: h.entrantAvg === undefined || h.entrantAvg === null ? null : number(h.entrantAvg),
      summary: text(h.summary),
      comments: (Array.isArray(h.comments) ? h.comments : [])
        .filter(Array.isArray)
        .map((c): [string, string] => [text(c[0]), text(c[1])]),
    },
  }
}

export const parseBiddingFile = (html: string) => findHands(html).map((h, i) => readHand(h, i + 1))

/** What the coach should fix in a hand. Wrong cards that still make a legal hand can't be found this way. */
export function bidIssues(q: BidQuestion, s: BidSolution | null | undefined): string[] {
  const out = [...(q.issues ?? [])]
  const n = handSize(q.hand)
  if (n !== 13) out.push(`ביד יש ${n} קלפים (צריך 13)`)
  if (q.hand.some((h) => new Set(h).size !== h.length)) out.push('יש קלף שמופיע פעמיים ביד')
  const bad = q.calls.findIndex((c, i) => !isLegalCall(q.calls.slice(0, i), c))
  if (bad >= 0) out.push(`${showCall(q.calls[bad])} לא חוקית בהכרזה הזו`)
  const never = (s?.marks ?? []).filter((m) => m.marks > 0 && !isLegalCall(q.calls, m.call)).map((m) => showCall(m.call))
  if (bad < 0 && never.length) out.push(`בטבלת הניקוד יש הכרזות שאי אפשר להכריז כאן: ${never.join(', ')}. כנראה ההכרזה עד כאן שגויה`)
  return out
}
