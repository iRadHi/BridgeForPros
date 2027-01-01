/**
 * The bot's bidding, by the group's convention card (MATCHES.md, section 3): five-card majors, better
 * minor, 1NT 15–17, 2/1 game forcing, Bergen, Jacoby 2NT, splinters, Drury, inverted minors, checkback,
 * fourth suit forcing, minor transfers, puppet Stayman, Texas, Ogust, key cards 1430 with DOPI, support
 * doubles, Multi-Landy.
 *
 * readAuction says what every call showed (and names the conventional ones); botCall picks the call of one
 * hand by rules, seeing only that hand and the calls made. bidsim.ts improves on it by trying calls out.
 */
import { SEATS, type Seat, type Vul } from './board'
import { hcpOf } from './auction'
import { auctionOver, bidRank, isBid, isLegalCall, lastBid, seatOfCall } from './bidding'

export interface BotCall {
  call: string
  /** For conventional calls: what it shows, told to the opponents. */
  alert?: string
}

const SUITS = 'SHDC'
type Suit = 'S' | 'H' | 'D' | 'C'
const ALL = [...SUITS] as Suit[]
const ix = (s: string) => SUITS.indexOf(s)
const isMajor = (s: string) => s === 'S' || s === 'H'
const other = (m: string) => (m === 'S' ? 'H' : 'S')

/** What a seat has shown so far. */
export interface Shown {
  min: number
  max: number
  /** Fewest / most cards in each suit ♠♥♦♣. */
  len: number[]
  cap: number[]
  balanced: boolean
  /** Its last call can't be passed. */
  forcing: boolean
}

/** Conventional calls by name, with what the opponents are told. */
const ALERTS: Record<string, string> = {
  strong2: 'חזק: 22+ נקודות או יד של משחק מלא',
  neg2: '0–7 נקודות',
  pos2: '8+ נקודות, מאוזן, מחייב למשחק',
  stay: 'סטיימן לא מחייב: שואל על רביעייה במייג׳ור (ייתכן בלי רביעייה)',
  no4: 'אין רביעייה במייג׳ור',
  trH: 'טרנספר: 5+ הארט',
  trS: 'טרנספר: 5+ ספייד',
  trC: 'טרנספר: 6+ קלאב',
  trD: 'טרנספר: 6+ דיאמונד',
  texH: 'טקסס: 6+ הארט, משחק מלא',
  texS: 'טקסס: 6+ ספייד, משחק מלא',
  puppet: 'פאפט סטיימן: שואל על חמישייה במייג׳ור',
  pup4: 'יש רביעייה במייג׳ור, אין חמישייה',
  pup0: 'אין רביעייה או חמישייה במייג׳ור',
  smS: 'מראה 4 ספייד',
  smH: 'מראה 4 הארט',
  jacoby: 'ג׳קובי: 4+ קלפי תמיכה, 12+ נקודות, מחייב למשחק',
  jMin: 'יד חלשה, 12–14 נקודות (לא מראה קלאב)',
  jSide: '15+ נקודות, 4+ קלפים בסדרה',
  jClubs: '15+ נקודות, 4+ קלאב',
  jBig: 'שישייה במייג׳ור, או 18–19 נקודות בלי רביעייה צדדית',
  jAskS: 'שואל על קוצר',
  jAskC: 'שואל על קיו-ביד',
  jShort: 'סינגלטון או חוסר בסדרה',
  jNone: 'אין קוצר',
  jCue: 'קיו-ביד: אס, מלך או קוצר בסדרה',
  jStop: 'יד חלשה, לא מתעניין בסלאם',
  bergen7: 'ברגן: 4 קלפי תמיכה, 5–9 נקודות',
  bergen10: 'ברגן: 4 קלפי תמיכה, 10–11 נקודות',
  pre3: 'חלש: 4 קלפי תמיכה, 0–5 נקודות',
  splinter: 'ספלינטר: 4+ קלפי תמיכה, סינגלטון או חוסר בסדרה, ערכי משחק',
  drury: 'דרורי: תמיכה במייג׳ור, 10–11 נקודות',
  druYes: 'פתיחה מלאה',
  druNo: 'פתיחה מינימלית',
  inv: 'מינור הפוך: תמיכה, 10+ נקודות, מחייב',
  weakRaise: 'תמיכה, 6–9 נקודות',
  force21: '2/1: מחייב למשחק',
  cbs: 'צ׳ק-באק סטיימן: שואל על תמיכה של 3 או רביעייה במייג׳ור',
  cbNo: 'אין תמיכה של 3 ואין רביעייה במייג׳ור',
  fourth: 'סדרה רביעית: מחייב למשחק, לא מראה את הסדרה',
  ogust: 'אוגוסט: שואל על כוח ועל איכות הסדרה',
  og1: 'חלש, סדרה חלשה',
  og2: 'חלש, סדרה טובה',
  og3: 'חזק, סדרה חלשה',
  og4: 'חזק, סדרה טובה',
  rkc: 'שאלת קלפי מפתח 1430',
  excl: 'אקסקלוז׳ן: קלפי מפתח בלי הסדרה הזו',
  qask: 'שואל על מלכת השליט',
  kings: 'שואל על מלכים',
  dopi: 'תשובה לשאלת קלפי מפתח אחרי הפרעה',
  supX: 'כפל תמיכה: בדיוק 3 קלפים בסדרת השותף',
  negX: 'כפל שלילי',
  maxX: 'כפל הזמנה למשחק מלא',
  ldd: 'כפל הובלה: מבקש הובלה בסדרה הזו',
  val: '10+ נקודות',
  cueR: 'תמיכה בסדרת השותף, 10+ נקודות',
  cueX: '12+ נקודות, מחייב',
  cueS: 'שואל על עוצר',
  mich: 'שתי סדרות של 5+',
  low2: '5–5 בשתי הסדרות הנמוכות',
  lX: 'מולטי לנדי: 5 במינור ו-4 במייג׳ור',
  l2C: 'מולטי לנדי: שני המייג׳ורים, 5–4 לפחות',
  l2D: 'מולטי לנדי: מייג׳ור ארוך אחד',
  l2M: 'מולטי לנדי: 5 במייג׳ור ו-4 במינור',
  askMin: 'שואל על המינור',
  pc: 'לשחק או לתקן',
  majX: 'שני המייג׳ורים',
  minN: 'שני המינורים',
}
/** Partner has to answer these by the system. */
const ASKS = ['stay', 'trH', 'trS', 'trC', 'trD', 'texH', 'texS', 'puppet', 'pup4', 'smS', 'smH', 'jacoby', 'jAskS', 'jAskC', 'drury', 'cbs', 'ogust', 'rkc', 'excl', 'qask', 'kings', 'lX', 'l2C', 'l2D', 'askMin', 'pc', 'majX', 'minN', 'low2', 'mich', 'strong2'] // prettier-ignore

const cheapest = (calls: string[], strain: string) => {
  const last = lastBid(calls)
  for (let l = 1; l <= 7; l++) if (!last || bidRank(l + strain) > bidRank(last)) return l
  return 8
}
/** The two lowest suits not bid by the opponents. */
const twoLowest = (theirs: string) => ALL.filter((s) => s !== theirs).slice(-2)

export interface Read {
  shown: Record<Seat, Shown>
  /** The name of each conventional call ('' = natural). */
  tags: string[]
  /** By side (0 = N-S, 1 = E-W): forced to game, and the trumps agreed. */
  gf: boolean[]
  trump: (Suit | null)[]
  /** The suit key cards are asked about. */
  keys: (Suit | null)[]
  /** Suits each side bid naturally. */
  natural: string[]
}

/** What every call so far showed. */
export function readAuction(dealer: Seat, calls: string[]): Read {
  const shown = {} as Record<Seat, Shown>
  for (const s of SEATS) shown[s] = { min: 0, max: 37, len: [0, 0, 0, 0], cap: [13, 13, 13, 13], balanced: false, forcing: false }
  const tags: string[] = []
  const gf = [false, false]
  const trump: (Suit | null)[] = [null, null]
  const keys: (Suit | null)[] = [null, null]
  const natural = ['', '']
  const bidsOf: Record<Seat, string[]> = { N: [], E: [], S: [], W: [] }
  const called = new Set<Seat>()
  const doubled = new Set<Seat>()
  /** Our notrump the conventions answer to: the level Stayman starts at, and who bid it. */
  const nt: ({ up: number; by: Seat; at: number } | null)[] = [null, null]
  let opener: Seat | null = null
  let opening = ''

  calls.forEach((c, i) => {
    const s = seatOfCall(dealer, i)
    const k = SEATS.indexOf(s) % 2
    const p = SEATS[(SEATS.indexOf(s) + 2) % 4]
    const o = shown[s]
    const P = shown[p]
    const first = !called.has(s)
    called.add(s)
    o.forcing = false
    const prev = calls.slice(0, i)
    const last = lastBid(prev)
    const rho = prev[i - 1] ?? 'P'
    const pTag = tags[i - 2] ?? ''
    const ours = bidsOf[p]
    const mine = bidsOf[s]
    const side = !!opener && (opener === s || opener === p)
    const theyActed = calls.some((x, j) => j < i && (i - j) % 2 === 1 && x !== 'P')
    const pts = (lo: number, hi: number) => {
      o.min = Math.max(o.min, lo)
      o.max = Math.max(o.min, Math.min(o.max, hi))
    }
    const length = (suit: string, n: number) => void (o.len[ix(suit)] = Math.max(o.len[ix(suit)], n))
    const cap = (suit: string, n: number) => void (o.cap[ix(suit)] = Math.min(o.cap[ix(suit)], n))
    const flat = () => {
      o.balanced = true
      o.len = o.len.map((n) => Math.max(n, 2))
      o.cap = o.cap.map((n) => Math.min(n, 5))
    }
    const tag = (name: string, forcing = false) => {
      tags[i] = name
      o.forcing = forcing
    }
    tags[i] = ''

    if (c === 'P') {
      if (pTag === 'rkc' && rho !== 'P') return tag('dopi')
      if (!opener) pts(0, 11)
      else if (opener === p && first && rho === 'P' && /^1[CDHS]$/.test(opening)) pts(0, 5)
      else if (!side && first && !ours.length && !doubled.has(p)) pts(0, 16)
      else if (rho === 'P' && !P.forcing && last && ours.at(-1) === last && P.min + o.min < 25) o.max = Math.min(o.max, Math.max(o.min, 25 - P.min))
      return
    }
    if (c === 'XX') {
      if (pTag === 'rkc') return tag('dopi')
      if (opener === s && mine.length === 1 && /^1[HS]$/.test(ours[0] ?? '') && ours[0][1] !== opening[1]) return (length(ours[0][1], 3), cap(ours[0][1], 3), tag('supX'))
      if (opener === p && first) return (pts(10, 37), tag('val', true))
      return
    }
    if (c === 'X') {
      const t = last![1]
      if (pTag === 'rkc') return tag('dopi')
      const art = tags[i - 1]
      if (isBid(rho) && !/^(lX|l2|strong2|cueR|force21|inv|weakRaise|og|pre3|j(Side|Clubs|Big|Stop|Ask|None)|pup0|pos2)/.test(art) && art) return (length(t, 5), tag('ldd'))
      if (opening === '1N' && !side && !mine.length && !ours.length && last === '1N' && !doubled.has(p)) return (pts(9, 37), doubled.add(s), tag('lX', true))
      if (opening === '2C' && !side && last === '2C') return (length('S', 4), length('H', 4), tag('majX', true))
      if (opener === s && mine.length === 1 && /^1[HS]$/.test(ours[0] ?? '') && ours[0][1] !== opening[1] && t !== 'N' && bidRank(last!) < bidRank('2' + ours[0][1]))
        return (length(ours[0][1], 3), cap(ours[0][1], 3), tag('supX', true))
      if (trump[k] && isMajor(trump[k]!) && t !== 'N' && last![0] === '3' && bidRank(last!) === bidRank('3' + trump[k]) - 1) return (pts(o.min + 3, 37), tag('maxX', true))
      if (!side && last && t !== 'N' && Number(last[0]) <= 4 && !ours.length && !mine.length) {
        const again = doubled.has(s)
        pts(again ? 16 : rho === 'P' && calls[i - 2] === 'P' && Number(last[0]) === 1 ? 9 : 11, 37)
        if (!again && !natural[1 - k].includes('N')) for (const q of ALL) if (!natural[1 - k].includes(q)) length(q, 3)
        doubled.add(s)
        return tag('tox', true)
      }
      if (opener === p && first && t !== 'N' && Number(last![0]) <= 4 && Number(opening[0]) === 1) {
        pts(Number(last![0]) > 1 ? 8 : 6, 37)
        for (const q of 'SH') if (q !== t && q !== opening[1] && !(t === 'H' && opening[1] !== 'S' && last![0] === '1' && q === 'H')) length(q, 4)
        return tag('negX', true)
      }
      return tag('pen')
    }

    const level = Number(c[0])
    const t = c[1] as Suit | 'N'
    const jump = !!last && level > cheapest(prev, t)
    const quiet = rho === 'P'
    mine.push(c)
    const nat = (n = 0) => {
      if (t === 'N') return
      if (n) length(t, n)
      if (!natural[k].includes(t)) natural[k] += t
      if (P.len[ix(t)] >= 3 && ours.some((b) => b[1] === t) && n) trump[k] ??= t
    }

    if (!opener) {
      opener = s
      opening = c
      if (c === '1N') (pts(15, 17), flat(), (nt[k] = { up: 2, by: s, at: i }))
      else if (c === '2N') (pts(20, 22), flat(), (nt[k] = { up: 3, by: s, at: i }))
      else if (c === '2C') (pts(20, 37), tag('strong2', true))
      else if (c === '3N') pts(16, 27)
      else if (level === 1) (pts(prev.length >= 2 ? 10 : 11, 21), nat(isMajor(t) ? 5 : 3), t === 'C' || t === 'D' ? (cap('S', 5), cap('H', 5)) : 0)
      else (pts(5, 10), nat(level + 4))
      return
    }

    // ---- key cards ----
    if (pTag === 'rkc' || pTag === 'excl') return tag(quiet ? 'rkcA' : 'dopi')
    if (pTag === 'qask' || pTag === 'kings') return tag('kingA')
    if ((pTag === 'rkcA' || pTag === 'dopi') && keys[k]) {
      if (c === '5N') return tag('kings', true)
      if (/^5[CD]$/.test(ours.at(-1)!) && t !== keys[k] && t !== 'N' && level === 5 && !(jump && t !== 'S')) return tag('qask', true)
      return tag('sign')
    }
    if (pTag === 'kingA') return tag('sign')
    if (c === '4N' && (ours.length || mine.length > 1)) {
      const before = ours.at(-1)
      const acc = pTag === 'acc' && tags[i - 4]?.startsWith('tr')
      if (trump[k] || !(before?.[1] === 'N' || !before || acc || pTag === 'no4')) {
        keys[k] = trump[k] ?? ([...ours, ...mine.slice(0, -1)].reverse().find((b) => b[1] !== 'N' && natural[k].includes(b[1]))?.[1] as Suit) ?? null
        if (keys[k]) return tag('rkc', true)
      }
      const by = nt[k]?.by === p ? (nt[k]!.up === 2 ? [16, 17] : [11, 12]) : [14, 18]
      return (pts(by[0], by[1]), tag('quant'))
    }
    if (trump[k] && level === 5 && jump && t !== 'N' && t !== trump[k] && gf[k]) return ((keys[k] = trump[k]), cap(t, 0), tag('excl', true))

    // ---- over our notrump ----
    const base = nt[k]
    if (base && base.by === p && i === base.at + 2 && quiet) {
      const up = base.up
      const inv = up === 2 ? 8 : 4
      if (c === '2C') return (pts(inv, 37), tag('stay', true))
      if (c === up + 'D') return (length('H', 5), tag('trH', true))
      if (c === up + 'H') return (length('S', 5), tag('trS', true))
      if (c === '2S') return (length('C', 6), tag('trC', true))
      if (c === '2N') return (length('D', 6), tag('trD', true))
      if (c === '3C') return (pts(up === 2 ? 9 : inv, 37), (gf[k] = true), tag('puppet', true))
      if (c === '4D') return (length('H', 6), tag('texH', true))
      if (c === '4H') return (length('S', 6), tag('texS', true))
      if (c === '3N') return pts(up === 2 ? 9 : 4, up === 2 ? 15 : 10)
      return (nat(6), pts(up === 2 ? 14 : 9, 37), void (o.forcing = level < 4))
    }
    if (base?.by === s && i === base.at + 4) {
      if (pTag === 'stay') return t === 'D' ? (cap('S', 3), cap('H', 3), tag('no4')) : t !== 'N' ? (nat(4), t === 'S' ? cap('H', 3) : undefined) : undefined
      if (pTag === 'puppet') {
        if (c === '3D') return tag('pup4', true)
        if (c === '3N') return (cap('S', 3), cap('H', 3), tag('pup0'))
        return nat(5)
      }
      const m = /^(tr|tex)(.)$/.exec(pTag)?.[2] as Suit | undefined
      if (m && t === m) {
        length(m, level > (isMajor(m) ? base.up : 3) && level < 4 ? 4 : 2)
        if (pTag.startsWith('tex')) trump[k] = m
        if (!natural[k].includes(m)) natural[k] += m
        return tag('acc')
      }
    }
    if (base?.by === p && i === base.at + 6) {
      const asked = tags[i - 4]
      if (pTag === 'pup4' && level === 3 && t === 'H') return (length('S', 4), tag('smS', true))
      if (pTag === 'pup4' && level === 3 && t === 'S') return (length('H', 4), tag('smH', true))
      const hi = base.up === 2 ? [8, 9, 15] : [2, 3, 10]
      if (c === '2N') return pts(hi[0], hi[1])
      if (c === '3N') return pts(hi[1], hi[2])
      if (asked === 'stay' && ours.at(-1)![1] === t) return ((trump[k] = t as Suit), nat(4), pts(level === 3 ? hi[0] : hi[1], level === 3 ? hi[1] : hi[2]))
      if (/^tr[HS]$/.test(asked) && t === asked[2]) return ((trump[k] = t as Suit), nat(6), pts(level === 3 ? hi[0] - 1 : hi[1] - 1, level === 3 ? hi[1] : hi[2]))
      if (/^tr/.test(asked) && t !== 'N') return (nat(4), pts(10, 37), (gf[k] = true), void (o.forcing = level < 4))
      if (t !== 'N') return nat(4)
    }
    if (base && (base.by === s || base.by === p) && !theyActed) return

    // ---- after our strong 2♣ ----
    if (side && opening === '2C') {
      if (opener === p && mine.length === 1) {
        if (!quiet) return (nat(5), pts(5, 37))
        if (c === '2D') return (pts(0, 7), tag('neg2'))
        gf[k] = true
        if (c === '2N') return (pts(8, 37), flat(), tag('pos2', true))
        return (nat(5), pts(8, 37), void (o.forcing = true))
      }
      if (opener === s && mine.length === 2) {
        if (c === '2N') return (pts(22, 24), flat(), void (nt[k] = { up: 3, by: s, at: i }))
        if (c === '3N') return (pts(25, 27), flat())
        gf[k] = true
        return (nat(5), void (o.forcing = level < 4))
      }
    }

    const cue = t !== 'N' && natural[1 - k].includes(t) && !natural[k].includes(t)
    const partnerSuit = t !== 'N' && ours.some((b) => b[1] === t) && natural[k].includes(t)

    // ---- after Jacoby 2NT: opener's answer, and what responder asks or shows over it ----
    if (side && quiet && trump[k] && /^j/.test(pTag)) {
      const m = trump[k]!
      if (pTag === 'jacoby') {
        if (c === '3C') return (pts(11, 14), tag('jMin', true))
        if (c === '3N') return (ALL.forEach((q) => q !== m && cap(q, 3)), pts(15, 21), tag('jBig', true))
        if (c === '3' + m) return (length('C', 4), pts(15, 21), tag('jClubs', true))
        if (level === 3) return (nat(4), pts(15, 21), tag('jSide', true))
      } else if (/^j(Min|Side|Clubs|Big)$/.test(pTag)) {
        // Looking for a slam opposite a weak hand takes more.
        if (level === 3) pts(pTag === 'jMin' ? 14 : 12, 37)
        if (c === '3' + m) return tag('jAskS', true)
        if (c === '3N') return tag('jAskC', true)
        if (level === 3) return (cap(t, 1), tag('jShort', true))
        if (c === '4' + m) return (pts(o.min, pTag === 'jMin' ? 17 : 15), tag('jStop'))
      } else if (pTag === 'jAskS') {
        if (c === '3N') return (ALL.forEach((q) => length(q, 2)), tag('jNone', true))
        if (t !== m && t !== 'N') return (cap(t, 1), tag('jShort', true))
      } else if (pTag === 'jAskC' && level === 4 && t !== m && t !== 'N') return tag('jCue', true)
    }

    if (side && opener === p) {
      // ---- responder ----
      const m = opening[1] as Suit
      const one = opening[0] === '1'
      const passed = o.max <= 11 && calls[SEATS.indexOf(s) - SEATS.indexOf(dealer) + (SEATS.indexOf(s) < SEATS.indexOf(dealer) ? 4 : 0)] === 'P'
      if (cue) {
        if (mine.length === 1 && opening[1] !== 'N') return ((trump[k] = m), length(m, isMajor(m) ? 3 : 4), pts(10, 37), tag('cueR', true))
        return ((gf[k] = true), pts(11, 37), tag('cueS', true))
      }
      if (mine.length === 1 && one && quiet && isMajor(m)) {
        if (c === '2N' && !passed) return ((trump[k] = m), length(m, 4), pts(12, 37), (gf[k] = true), tag('jacoby', true))
        if (c === '3C') return ((trump[k] = m), length(m, 4), pts(5, 9), tag('bergen7', true))
        if (c === '3D') return ((trump[k] = m), length(m, 4), pts(8, 11), tag('bergen10', true))
        if (c === '3' + m) return ((trump[k] = m), length(m, 4), pts(0, 5), tag('pre3'))
        if (t !== 'N' && t !== m && level === cheapest(prev, t) + 2) return ((trump[k] = m), length(m, 4), cap(t, 1), pts(9, 15), (gf[k] = true), tag('splinter', true))
        if (c === '2C' && passed) return ((trump[k] = m), length(m, 3), pts(8, 11), tag('drury', true))
      }
      if (c === '2N' && mine.length === 1 && /^2[DHS]$/.test(opening) && quiet) return (pts(13, 37), tag('ogust', true))
      if (pTag === 'og1' || pTag === 'og2' || pTag === 'og3' || pTag === 'og4') return tag('sign')
      const rebid1N = ours.at(-1) === '1N' && !theyActed
      if (rebid1N && c === '2C' && isMajor(mine[0][1])) return (pts(10, 37), tag('cbs', true))
      if (partnerSuit) {
        const by = level - Number(ours.filter((b) => b[1] === t).at(-1)![0])
        if (mine.length > 1) {
          if (gf[k]) nat(isMajor(t) ? 2 : 3)
          else (nat(isMajor(t) ? 2 : 3), level === 2 ? pts(o.min, 10) : level === 3 ? pts(10, 12) : pts(11, 37))
        } else if (!one) nat(2)
        else if (!isMajor(t) && quiet && level === 2) (nat(4), pts(10, 37), cap('S', 3), cap('H', 3), tag('inv', true))
        else if (!isMajor(t) && quiet && level === 3) (nat(5), pts(5, 9), tag('weakRaise'))
        else if (by === 1) (nat(isMajor(t) ? 3 : 4), pts(5, 10))
        else if (by === 2) (nat(4), pts(3, 9))
        else (nat(4), pts(3, 12))
        return
      }
      if (t === 'N') {
        if (mine.length === 1 && one) {
          if (level === 1) pts(quiet ? 5 : 7, isMajor(m) ? 11 : 10)
          else if (level === 2) pts(10, 12)
          else if (level === 3) pts(12, 16)
          if (level > 1 && quiet) flat()
        } else if (level === 2 && !gf[k]) pts(10, 12)
        else if (level === 3 && !gf[k]) pts(12, 17)
        return
      }
      if (mine.length === 1) {
        if (rho === 'X' && level >= 2) return (nat(5), pts(5, 9))
        const two = one && level === 2 && quiet && !jump && !passed
        nat(level === 1 ? 4 : level === 2 && quiet && t !== 'H' ? 4 : 5)
        pts(level === 1 ? 5 : two ? 12 : jump ? 12 : 9, 37)
        if (level === 1 && isMajor(t) && !isMajor(m) && t === 'S' && quiet) void 0
        o.forcing = !passed || !quiet
        if (two || (jump && one)) ((gf[k] = true), tag(two ? 'force21' : '', true))
        return
      }
      if (mine.slice(0, -1).some((b) => b[1] === t)) {
        nat(gf[k] ? 5 : level === 2 ? 5 : 6)
        if (!gf[k]) pts(jump || level === 3 ? 10 : o.min, level >= 4 ? 15 : jump || level === 3 ? 12 : 10)
        return
      }
      const known = new Set(natural[k])
      if (known.size === 3 && !known.has(t) && level >= 2 && !gf[k] && !theyActed) return (pts(12, 37), (gf[k] = true), tag('fourth', true))
      if (trump[k] && level >= 3) return void (o.forcing = level < 5)
      nat(4)
      o.forcing = !rebid1N || jump || level > 2 || ix(t) < ix(mine[0][1])
      if (level >= 3) (pts(11, 37), (gf[k] = true))
      return
    }

    if (side) {
      // ---- opener again ----
      const m = opening[1] as Suit
      if (pTag === 'ogust' && level === 3 && t !== 'N') {
        const n = 'CDHS'.indexOf(t)
        pts(n < 2 ? 5 : 8, n < 2 ? 8 : 10)
        return tag('og' + (n + 1))
      }
      if (pTag === 'drury') {
        if (c === '2D') return (pts(13, 21), tag('druYes', true))
        if (c === '2' + m) return (pts(10, 13), tag('druNo'))
      }
      if (pTag === 'cbs') {
        const y = mine.length && ours[0][1]
        if (c === '2D') return (cap(y as string, 2), tag('cbNo'))
        if (t === y) return (length(t, 3), void (trump[k] = P.len[ix(t)] >= 5 ? (t as Suit) : trump[k]))
        if (level === 2 && t !== 'N') return nat(4)
        return
      }
      if (cue) return ((gf[k] = true), pts(16, 37), tag('cueS', true))
      if (/^(bergen|pre3|splinter|cueR)/.test(pTag) || (trump[k] && t === trump[k])) {
        if (t !== trump[k]) return void (o.forcing = true)
        const lowest = level === cheapest(prev, t)
        if (!gf[k]) pts(level >= 4 ? 14 : ours.at(-1)![0] === '2' && level === 3 && !theyActed ? 16 : o.min, lowest && level < 4 ? 17 : 21)
        return
      }
      if (partnerSuit) {
        const y = Number(ours.filter((b) => b[1] === t).at(-1)![0])
        if (gf[k]) nat(isMajor(t) ? 3 : 4)
        else if (level - y === 1) (nat(isMajor(t) ? 3 : 4), pts(o.min, 15))
        else if (level - y === 2 && level < 4) (nat(4), pts(15, 18))
        else (nat(4), pts(17, 21))
        return
      }
      if (t === 'N') {
        if (level === 1) (flat(), pts(11, 14))
        else if (gf[k]) return void (level === 2 ? flat() : 0)
        else if (level === 2) (flat(), pts(jump ? 18 : 11, jump ? 19 : pTag === 'inv' ? 14 : 19))
        else pts(16, 21)
        return
      }
      if (t === m) {
        nat(gf[k] ? 5 : 6)
        if (!gf[k]) pts(jump ? 15 : o.min, jump ? 18 : 16)
        return
      }
      const reverse = level === 2 && ix(t) < ix(m) && ours[0]?.[0] === '1'
      nat(isMajor(t) || level > 1 ? 4 : 4)
      if (!gf[k]) pts(jump ? 18 : reverse ? 16 : o.min, jump || reverse ? 21 : 18)
      if (jump && ours.length && !gf[k]) gf[k] = true
      o.forcing = jump || reverse || gf[k]
      return
    }

    // ---- the side that didn't open ----
    const pardX = doubled.has(p)
    if (first && !ours.length && !pardX) {
      if (opening === '1N' && last === '1N') {
        pts(8, 17)
        if (c === '2C') return (length('S', 4), length('H', 4), tag('l2C', true))
        if (c === '2D') return tag('l2D', true)
        if (c === '2H' || c === '2S') return (nat(5), tag('l2M'))
        return (nat(6), pts(5, 12))
      }
      if (opening === '2C') return t === 'N' ? (length('D', 5), length('C', 5), tag('minN', true)) : (nat(5), pts(0, 12))
      if (t === 'N') {
        if (level === 2 && last![0] === '1' && !(prev.at(-1) === 'P' && prev.at(-2) === 'P')) {
          for (const q of twoLowest(last![1])) length(q, 5)
          return (pts(5, 37), tag('low2', true))
        }
        const balancing = prev.at(-1) === 'P' && prev.at(-2) === 'P'
        if (level > 2) return pts(15, 24)
        flat()
        pts(balancing && level === 1 ? 11 : 15, balancing && level === 1 ? 14 : 18)
        nt[k] = { up: level + 1, by: s, at: i }
        return
      }
      if (cue) {
        if (Number(opening[0]) >= 2) {
          if (isMajor(t)) length(other(t), 5)
          else (length('S', 5), length('H', 5))
          return (pts(12, 37), tag('mich', true))
        }
        return (pts(16, 37), tag('cueS', true))
      }
      if (jump && level <= 3) return (nat(6), pts(5, 10))
      nat(level >= 4 ? 6 : 5)
      return pts(level === 1 ? 8 : level === 2 ? 11 : 12, level >= 4 ? 21 : 17)
    }
    if (pTag === 'lX' || pTag === 'l2C' || pTag === 'l2D' || pTag === 'majX' || pTag === 'minN' || pTag === 'low2' || pTag === 'mich') {
      if ((pTag === 'l2D' && !jump) || (pTag === 'lX' && c === '2C')) return tag('pc', true)
      return
    }
    if (pTag === 'l2M' && c === '2N') return (pts(10, 37), tag('askMin', true))
    if (pTag === 'pc' || pTag === 'askMin') return nat(isMajor(t) ? 6 : 5)
    if (cue) {
      if (pTag === 'tox') return (pts(12, 37), tag('cueX', true))
      const own = ours[0]?.[1] as Suit | undefined
      if (own && (own as string) !== 'N' && mine.length === 1) return ((trump[k] = own), length(own, 3), pts(10, 37), tag('cueR', true))
      return (pts(15, 37), tag('cueS', true))
    }
    if (partnerSuit) {
      const weak = mine.length === 1 && jump && level < 4
      return (nat(3), weak ? (length(t, 4), pts(2, 9)) : level >= 4 ? pts(6, 16) : mine.length === 1 ? pts(5, 10) : undefined)
    }
    if (pardX && mine.length === 1) {
      if (t === 'N') pts(level === 1 ? 6 : level === 2 ? 10 : 12, level === 1 ? 10 : level === 2 ? 12 : 18)
      else (nat(level >= 4 ? 5 : 4), pts(jump ? 8 : 0, jump ? (level >= 4 ? 15 : 11) : rho === 'P' ? 8 : 10))
      return
    }
    if (t === 'N') return pts(level === 1 ? 8 : level === 2 ? 12 : 14, level === 1 ? 12 : level === 2 ? 15 : 20)
    nat(5)
    if (mine.length > 1) return pts(doubled.has(s) ? 17 : o.min, 21)
    pts(level === 1 ? 7 : 9, 17)
    o.forcing = level === 1 || (level === 3 && !jump)
  })
  return { shown, tags, gf, trump, keys, natural }
}

// ---------------------------------------------------------------- choosing a call

interface Hand {
  h: string[]
  hcp: number
  len: number[]
  bal: boolean
}
const handOf = (h: string[]): Hand => {
  const len = h.map((x) => x.length)
  const shape = [...len].sort((a, b) => b - a).join('')
  return { h, hcp: hcpOf(h), len, bal: ['4333', '4432', '5332'].includes(shape) }
}
/** Points in support of a trump suit: honours plus shortness. */
function support(x: Hand, trump: string): number {
  const n = x.len[ix(trump)]
  const worth = n >= 4 ? [5, 3, 1] : n === 3 ? [3, 2, 1] : [0, 0, 0]
  return x.hcp + x.len.reduce((p, l, i) => p + (i !== ix(trump) && l < 3 ? worth[l] : 0), 0)
}
/** Points for a hand that bids its own suit: a point for each card past five in it. */
const long = (x: Hand) => x.hcp + Math.max(0, Math.max(...x.len) - 5)
const honours = (h: string) => [...h].filter((r) => 'AKQJT'.includes(r)).length
const tops = (h: string) => [...h].filter((r) => 'AKQ'.includes(r)).length
const goodSuit = (h: string) => tops(h) >= 2 || honours(h) >= 3
/** A stopper in a suit (no holding given = they bid notrump: nothing to stop). */
const stopper = (h = 'A') => h[0] === 'A' || (h.length >= 2 && h[0] === 'K') || (h.length >= 3 && h[0] === 'Q') || (h.length >= 4 && h[0] === 'J')
/** First or second-round control of a suit. */
const control = (x: Hand, s: string) => /[AK]/.test(x.h[ix(s)]) || x.len[ix(s)] <= 1
/** A side suit without one. */
const openSuit = (x: Hand, trump: string) => [...ALL].reverse().find((s) => s !== trump && !control(x, s))
/** The suits by length, longest first; equal ones the higher first. */
const byLength = (x: Hand) => [...ALL].sort((a, b) => x.len[ix(b)] - x.len[ix(a)] || ix(a) - ix(b))

/** Everything about the auction as the seat to call sees it. */
interface Ctx {
  x: Hand
  calls: string[]
  me: Seat
  /** My / partner's / their bids in order. */
  mine: string[]
  pard: string[]
  theirs: string[]
  first: { i: number; call: string } | null
  weOpened: boolean
  shown: Record<Seat, Shown>
  p: Shown
  vul: boolean
  /** Names of partner's last call, my last one, and all of them. */
  pTag: string
  myTag: string
  tags: string[]
  gf: boolean
  trump: Suit | null
  keys: Suit | null
  /** The opponents' natural suits. */
  their: string
  our: string
  /** Partner made its last call and right-hand opponent passed. */
  quiet: boolean
  passed: boolean
}

function context(hand: string[], dealer: Seat, calls: string[], vul: Vul, read: Read): Ctx {
  const n = calls.length
  const me = seatOfCall(dealer, n)
  const k = SEATS.indexOf(me) % 2
  const at = (d: number) => calls.filter((c, i) => (n - i) % 4 === d % 4 && isBid(c))
  const firstI = calls.findIndex(isBid)
  return {
    x: handOf(hand),
    calls,
    me,
    mine: at(0),
    pard: at(2),
    theirs: calls.filter((b, i) => (n - i) % 2 === 1 && isBid(b)),
    first: firstI < 0 ? null : { i: firstI, call: calls[firstI] },
    weOpened: firstI >= 0 && (n - firstI) % 2 === 0,
    shown: read.shown,
    p: read.shown[SEATS[(SEATS.indexOf(me) + 2) % 4]],
    vul: vul === 'all' || vul === (k ? 'ew' : 'ns'),
    pTag: read.tags[n - 2] ?? '',
    myTag: read.tags[n - 4] ?? '',
    tags: read.tags,
    gf: read.gf[k],
    trump: read.trump[k],
    keys: read.keys[k],
    their: read.natural[1 - k],
    our: read.natural[k],
    quiet: calls[n - 1] === 'P',
    passed: firstI >= 0 && calls.slice(0, firstI).some((_, i) => (n - i) % 4 === 0),
  }
}

/** The call of the seat to act. */
export function botCall(hand: string[], dealer: Seat, calls: string[], vul: Vul, read = readAuction(dealer, calls)): BotCall {
  if (auctionOver(calls)) return { call: 'P' }
  const call = ruleCall(context(hand, dealer, calls, vul, read))
  return withAlert(dealer, calls, isLegalCall(calls, call) ? call : 'P')
}

/** The call with what it says, when it isn't natural. */
export function withAlert(dealer: Seat, calls: string[], call: string): BotCall {
  const name = call === 'P' ? '' : readAuction(dealer, [...calls, call]).tags[calls.length]
  if (name === 'rkcA') return { call, alert: `קלפי מפתח: ${{ C: '1 או 4', D: '0 או 3', H: '2 בלי מלכת השליט', S: '2 עם מלכת השליט' }[call[1]] ?? ''}` }
  return ALERTS[name] ? { call, alert: ALERTS[name] } : { call }
}

/** Is there a convention to answer or finish here, so the rules alone decide? */
export function bySystem(hand: string[], dealer: Seat, calls: string[], vul: Vul, read: Read): boolean {
  const c = context(hand, dealer, calls, vul, read)
  return !c.first || (c.quiet && ASKS.includes(c.pTag)) || (c.pTag === 'rkc' && !c.quiet)
}

function ruleCall(c: Ctx): string {
  if (!c.first) return open(c)
  return slam(c) ?? answer(c) ?? (c.weOpened ? constructive(c) : defend(c))
}

function open({ x, calls, vul }: Ctx): string {
  const [a, b] = byLength(x)
  const pos = calls.length
  if (x.bal && x.hcp >= 15 && x.hcp <= 17) return '1N'
  if (x.bal && x.hcp >= 20 && x.hcp <= 21) return '2N'
  // Nine tricks in hand with a long major is strong too.
  if (x.hcp >= 22 || (x.hcp >= 19 && x.len[ix(a)] >= 6 && tops(x.h[ix(a)]) === 3 && isMajor(a))) return '2C'
  const twenty = x.hcp + x.len[ix(a)] + x.len[ix(b)] >= 20
  const enough =
    pos === 3
      ? x.hcp >= 14 || (x.hcp >= 11 && x.hcp + x.len[0] >= 15)
      : x.hcp >= 12 || (x.hcp >= 11 && (twenty || x.len[ix(a)] >= 5)) || (x.hcp >= 10 && twenty && x.len[ix(b)] >= 5) || (pos === 2 && x.hcp >= 10 && isMajor(a) && x.len[ix(a)] >= 5 && goodSuit(x.h[ix(a)]))
  if (enough) {
    if (x.len[ix(a)] >= 5) return '1' + a
    // No five-card suit: the longer minor; 4-4 diamonds, 3-3 clubs.
    return x.len[2] > x.len[3] || (x.len[2] === 4 && x.len[3] === 4) ? '1D' : '1C'
  }
  if (pos < 3 && x.hcp >= 5 && x.hcp <= 10) {
    const L = x.len[ix(a)]
    const otherMajor = ['S', 'H'].some((m) => m !== a && x.len[ix(m)] >= 4)
    if (L >= 8 && isMajor(a)) return '4' + a
    if (L >= 7 && (goodSuit(x.h[ix(a)]) || !vul)) return '3' + a
    if (L === 6 && a !== 'C' && !otherMajor && (goodSuit(x.h[ix(a)]) || (!vul && pos === 2)) && x.hcp >= (vul ? 7 : 5)) return '2' + a
  }
  return 'P'
}

// ---- slam conventions ----

const keyCards = (x: Hand, trump: string, not = '') =>
  x.h.filter((s, i) => s.includes('A') && SUITS[i] !== not).length + (x.h[ix(trump)].includes('K') ? 1 : 0)

function slam(c: Ctx): string | null {
  const { x, calls, pTag, myTag, keys, pard } = c
  const last = lastBid(calls)!
  const over = (n: number) => {
    // n steps above the last bid.
    const r = bidRank(last) + n
    return `${Math.floor(r / 5) + 1}${'CDHSN'[r % 5]}`
  }
  const queen = (s: string) => x.h[ix(s)].includes('Q') || x.len[ix(s)] + c.p.len[ix(s)] >= 10
  if (keys && (pTag === 'rkc' || pTag === 'excl')) {
    const not = pTag === 'excl' ? calls.at(-2)![1] : ''
    const k = keyCards(x, keys, not)
    if (!c.quiet) {
      // DOPI / ROPI: double or redouble = none (or 3), pass = 1 (or 4), then up the line.
      if (k === 0 || k === 3) return calls.at(-1) === 'X' ? 'XX' : 'X'
      if (k === 1 || k === 4) return 'P'
      return over(queen(keys) ? 2 : 1)
    }
    const step = (k === 1 || k === 4 ? 1 : k === 0 || k === 3 ? 2 : queen(keys) ? 4 : 3)
    // Exclusion answers 0314: the first two steps the other way round.
    return over(pTag === 'excl' && step < 3 ? 3 - step : step)
  }
  if (keys && c.quiet && (pTag === 'qask' || pTag === 'kings')) {
    if (pTag === 'qask' && !queen(keys)) return over(1) === '5' + keys || bidRank('5' + keys) > bidRank(last) ? '5' + keys : '6' + keys
    const king = [...ALL].reverse().find((s) => s !== keys && x.h[ix(s)].includes('K') && bidRank('6' + s) < bidRank('6' + keys))
    return king ? '6' + king : '6' + keys
  }
  if (keys && myTag === 'rkc' && (pTag === 'rkcA' || pTag === 'dopi')) {
    const k = keyCards(x, keys)
    const a = pTag === 'rkcA' ? 'CDHS'.indexOf(pard.at(-1)![1]) : calls.at(-2) === 'P' ? 0 : calls.at(-2) === 'X' || calls.at(-2) === 'XX' ? 1 : 2
    const high = c.p.min >= 15 || c.p.max > 16
    const theirs = a === 0 ? (k + 4 <= 5 && c.p.min >= 17 ? 4 : 1) : a === 1 ? (k + 3 <= 5 && (c.p.min >= 13 || (high && k <= 2)) ? 3 : 0) : 2
    const all = k + theirs
    const sure = queen(keys) || a === 3
    const lo = support(x, keys) + c.p.min
    if (all >= 5 && c.quiet) {
      if (sure && lo >= 36) return '7' + keys
      if (!sure && a < 2 && lo >= 34 && bidRank(over(1)) < bidRank('5' + keys)) return over(1)
      if (sure && lo >= 34 && bidRank('5N') > bidRank(last)) return '5N'
    }
    // Two key cards out, or one and the queen of a thin suit: stop.
    const to = all >= 5 || (all === 4 && (sure || x.len[ix(keys)] + c.p.len[ix(keys)] >= 9)) ? '6' : '5'
    if (to === '5' && bidRank('5' + keys) <= bidRank(last)) return last[1] === keys ? 'P' : '6' + keys
    return to + keys
  }
  if (keys && pTag === 'kingA' && c.quiet) {
    const s = last[1]
    if (s === keys) return Number(last[0]) === 5 && keyCards(x, keys) >= 3 ? '6' + keys : 'P'
    // Partner has the queen (or the king I need): enough for all the tricks?
    return support(x, keys) + c.p.min >= 36 ? '7' + keys : '6' + keys
  }
  if (pTag === 'sign' && c.quiet) return 'P'
  return null
}

/** Ask for key cards (or name the slam) when the points are there. */
const slamTry = (c: Ctx, trump: string): string | null => {
  const lo = Math.max(c.x.hcp, support(c.x, trump)) + c.p.min
  if (lo < 32 || cheapest(c.calls, 'N') > 4 || c.calls.includes('4N')) return null
  return '4N'
}

// ---- answers to partner's conventional calls ----

function answer(c: Ctx): string | null {
  const { x, pTag, calls, pard, mine } = c
  const room = (s: string) => cheapest(calls, s)
  const rho = calls.at(-1)!
  // Double a conventional bid to ask for its lead.
  if (isBid(rho) && rho[1] !== 'N' && ['stay', 'trH', 'trS', 'trC', 'trD', 'rkcA', 'puppet', 'texH', 'texS', 'drury', 'cbs', 'fourth', 'neg2'].includes(c.tags[calls.length - 1])) {
    const h = x.h[ix(rho[1])]
    if (h.length >= 5 && tops(h) >= 2 && !c.weOpened) return 'X'
    if (rho[0] >= '4' && tops(h) >= 2 && !c.weOpened) return 'X'
  }
  // The trumps are named below a double too: finish the transfer with support.
  if (!c.quiet) return null
  switch (pTag) {
    case 'stay':
      return x.len[1] >= 4 ? '2H' : x.len[0] >= 4 ? '2S' : '2D'
    case 'trH':
    case 'trS': {
      const l = room(pTag[2])
      return (l === 2 && x.hcp >= 17 && x.len[ix(pTag[2])] >= 4 ? 3 : l) + pTag[2]
    }
    case 'trC':
    case 'trD':
      return '3' + pTag[2]
    case 'texH':
    case 'texS':
      return '4' + pTag[3]
    case 'puppet':
      return x.len[1] >= 5 ? '3H' : x.len[0] >= 5 ? '3S' : x.len[0] === 4 || x.len[1] === 4 ? '3D' : '3N'
    case 'pup4': {
      const [S, H] = x.len
      return S === 4 ? '3H' : H === 4 ? '3S' : '3N'
    }
    case 'smS':
    case 'smH':
      return x.len[ix(pTag[2])] >= 4 ? '4' + pTag[2] : '3N'
    case 'jacoby': {
      const m = c.trump!
      if (x.hcp < 15) return '3C'
      const side = byLength(x).find((s) => s !== m && x.len[ix(s)] >= 4)
      return side === 'C' ? '3' + m : side ? '3' + side : '3N'
    }
    case 'jMin':
    case 'jSide':
    case 'jClubs':
    case 'jBig': {
      const m = c.trump!
      const have = support(x, m) + c.p.min
      // Room to look for a slam: my short suit, a suit without a control, or else partner's short suit.
      if (have >= 29) {
        const free = (b: string) => bidRank(b) > bidRank(lastBid(calls)!)
        const short = ALL.find((s) => s !== m && x.len[ix(s)] <= 1 && room(s) === 3)
        if (short) return '3' + short
        if (have >= 31 && openSuit(x, m) && free('3N')) return '3N'
        if (free('3' + m)) return '3' + m
      }
      return have >= 32 ? '4N' : '4' + m
    }
    case 'jAskS': {
      const short = ALL.find((s) => s !== c.trump && x.len[ix(s)] <= 1)
      return short ? room(short) + short : '3N'
    }
    case 'jAskC': {
      const m = c.trump!
      const cue = [...ALL].reverse().find((s) => room(s) === 4 && bidRank('4' + s) < bidRank('4' + m) && control(x, s))
      return '4' + (cue ?? m)
    }
    case 'jCue': {
      // Partner skipped the suit I worried about: two quick losers there.
      const m = c.trump!
      const open = openSuit(x, m)
      const cue = pard.at(-1)!
      return support(x, m) + c.p.min >= 31 && !(open && bidRank('4' + open) < bidRank(cue)) ? '4N' : '4' + m
    }
    case 'jShort':
    case 'jNone': {
      const m = c.trump!
      // Strength facing partner's shortness is wasted.
      const waste = pTag === 'jShort' ? hcpOf([x.h[ix(pard.at(-1)![1])].replace('A', '')]) : 0
      const have = support(x, m) - waste + (pTag === 'jShort' ? 3 : 0)
      return have + c.p.min >= (pTag === 'jShort' ? 31 : 32) ? '4N' : '4' + m
    }
    case 'splinter': {
      const m = c.trump!
      const waste = hcpOf([x.h[ix(pard.at(-1)![1])].replace('A', '')])
      return long(x) - waste >= 16 && x.h.filter((h) => h[0] === 'A').length >= 1 ? '4N' : '4' + m
    }
    case 'bergen7':
    case 'bergen10': {
      const m = c.trump!
      const have = support({ ...x, len: x.len.map((l, i) => (i === ix(m) ? l : l)) }, m)
      if (pTag === 'bergen10' && have >= 22) return '4N'
      return have >= (pTag === 'bergen7' ? 17 : 14) ? '4' + m : '3' + m
    }
    case 'drury': {
      const m = c.trump!
      const have = support(x, m)
      return have >= 22 ? '4N' : have >= 15 ? '4' + m : have >= 13 && x.len[ix(m)] >= 6 ? '4' + m : '2' + m
    }
    case 'druYes':
      return (support(x, c.trump!) >= 11 ? '3' : '2') + c.trump
    case 'cbs': {
      const y = pard[0][1]
      if (y === 'S' && x.len[1] >= 4) return '2H'
      if (x.len[ix(y)] >= 3) return '2' + y
      if (y === 'H' && x.len[0] >= 4) return '2S'
      return '2D'
    }
    case 'ogust': {
      const bad = !(tops(x.h[ix(mine[0][1])]) >= 2)
      const strong = x.hcp >= 8
      return '3' + 'CDHS'[(strong ? 2 : 0) + (bad ? 0 : 1)]
    }
    case 'og1':
    case 'og2':
    case 'og3':
    case 'og4': {
      const t = mine[0] === '2N' ? pard[0][1] : ''
      const n = x.len[ix(t)]
      const need = { og1: 18, og2: 16, og3: 15, og4: 13 }[pTag]
      if (isMajor(t)) return x.hcp >= need && n >= 1 ? '4' + t : room(t) === 3 ? '3' + t : '4' + t
      if ((pTag === 'og2' || pTag === 'og4') && n >= 2 && x.hcp >= 14) return '3N'
      return x.hcp >= 18 ? '3N' : room(t) + t
    }
    case 'l2C': {
      const m = x.len[0] > x.len[1] ? 'S' : 'H'
      const have = support(x, m)
      const n = x.len[ix(m)]
      return (n >= 4 && have >= 14 ? '4' : n >= 4 && have >= 10 ? '3' : '2') + m
    }
    case 'l2D':
      if (Math.min(x.len[0], x.len[1]) >= 3 && x.hcp >= 12) return '4H'
      return '2H'
    case 'lX':
      if (x.bal && x.hcp >= 9) return 'P'
      if (Math.max(x.len[0], x.len[1]) >= 5) return '2' + (x.len[0] >= x.len[1] ? 'S' : 'H')
      return '2C'
    case 'pc': {
      const t = lastBid(calls)![1]
      if (x.len[ix(t)] >= 5) return x.hcp >= 14 && c.p.min >= 10 ? (room(t) <= 4 ? '3' + t : 'P') : 'P'
      const own = byLength(x)[0]
      return room(own) + own
    }
    case 'askMin':
      return '3' + (x.len[2] > x.len[3] ? 'D' : 'C')
    case 'majX':
    case 'minN':
    case 'low2':
    case 'mich': {
      const known = ALL.filter((s) => c.p.len[ix(s)] >= 4 || (pTag === 'mich' && !isMajor(s) && c.p.len.filter((n) => n >= 5).length < 2 && s !== c.their[0]))
      const s = known.sort((a, b) => x.len[ix(b)] - x.len[ix(a)] || ix(a) - ix(b))[0]
      if (!s) return null
      const l = room(s)
      const n = x.len[ix(s)]
      const game = isMajor(s) ? 4 : 5
      if (n >= 3 && support(x, s) >= (pTag === 'mich' ? 9 : 13) && l <= game) return game + s
      if (n >= 4 && support(x, s) >= 7 && l < game) return Math.min(game, l + (pTag === 'low2' ? 1 : 0)) + s
      return l + s
    }
    default:
      return null
  }
}

// ---- our side opened ----

function constructive(c: Ctx): string {
  const { x, calls, mine, pard, first, theirs } = c
  const op = first!.call
  const iOpened = (calls.length - first!.i) % 4 === 0
  const rho = calls.at(-1)!
  const quiet = !theirs.length && !calls.some((b, i) => (calls.length - i) % 2 === 1 && b !== 'P')

  if (/^(1N|2N)$/.test(op) && quiet) return iOpened ? ntOpener(c, op) : ntResponder(c, op)
  // They came in over our notrump: natural bids, values double.
  if (/^(1N|2N)$/.test(op) && !iOpened && !mine.length && pard.length === 1) {
    if (rho === 'X') return x.hcp >= 9 && op === '1N' ? 'XX' : x.hcp < 5 && byLength(x)[0] !== 'C' && x.len[ix(byLength(x)[0])] >= 5 ? '2' + byLength(x)[0] : 'P'
    const s = byLength(x)[0]
    if (op === '1N' && x.len[ix(s)] >= 5 && cheapest(calls, s) === 2 && !c.their.includes(s) && x.hcp >= 4) return '2' + s
    if (isMajor(s) && x.len[ix(s)] >= 6 && x.hcp >= (op === '1N' ? 9 : 4) && cheapest(calls, s) <= 4) return '4' + s
    if (x.hcp >= (op === '1N' ? 9 : 4) && cheapest(calls, 'N') <= 3 && stopper(x.h[ix(rho[1])])) return '3N'
    return x.hcp >= (op === '1N' ? 8 : 5) && rho[0] <= '3' ? 'X' : 'P'
  }
  if (/^(1N|2N)$/.test(op) && iOpened && mine.length === 1 && !quiet) {
    // Partner doubled them, or bid naturally over them: leave it, with a good fit raise.
    if (/^tr[HS]$/.test(c.pTag)) return x.len[ix(c.pTag[2])] >= 3 && cheapest(calls, c.pTag[2]) <= 3 ? cheapest(calls, c.pTag[2]) + c.pTag[2] : 'P'
    const l = pard[0]
    if (!l || Number(l[0]) >= 3 || l[1] === 'N' || !isMajor(l[1])) return 'P'
    return x.hcp >= 17 && x.len[ix(l[1])] >= 4 && cheapest(calls, l[1]) <= 3 ? '3' + l[1] : 'P'
  }
  if (op === '2C') {
    if (!iOpened && !mine.length) {
      if (!quiet) return general(c)
      if (x.hcp < 8) return '2D'
      const s = byLength(x)[0]
      if (x.len[ix(s)] >= 5) return (isMajor(s) ? '2' : '3') + s
      return '2N'
    }
    if (iOpened && mine.length === 1) {
      if (x.bal || (x.len.every((l) => l >= 1) && Math.max(...x.len) <= 4)) return x.hcp <= 24 && cheapest(calls, 'N') === 2 ? '2N' : cheapest(calls, 'N') <= 3 ? '3N' : general(c)
      const s = byLength(x)[0]
      if (c.p.len[ix(s)] >= 5) return general(c)
      return cheapest(calls, s) + s
    }
    // Over 2♣ – 2♦ – 2NT the same answers as over a 2NT opening.
    if (!iOpened && mine.length === 1 && mine[0] === '2D' && pard.at(-1) === '2N' && quiet) return ntResponder(c, '2N')
    if (mine.includes('2N') && iOpened && quiet && pard[0] === '2D') return ntOpener(c, '2N')
    return general(c)
  }
  if (!iOpened && !mine.length && !calls.some((b, i) => (calls.length - i) % 4 === 0 && b === 'X')) return respond(c, op, rho)
  if (iOpened && mine.length === 1 && pard.length === 1) return rebid(c, op)
  if (iOpened && mine.length === 1 && !pard.length && c.pTag === 'negX') return overNegative(c)
  if (iOpened && mine.length === 1 && !pard.length) return reopen(c)
  if (!iOpened && mine.length === 1 && pard.length === 2) return second(c)
  return general(c)
}

function respond(c: Ctx, op: string, rho: string): string {
  const { x, calls, vul, passed } = c
  const t = op[1]
  const n = x.len[ix(t)]
  const pts = support(x, t)
  const over = isBid(rho)
  const room = (s: string) => cheapest(calls, s)
  // Partner's preempt: raise with support, ask or bid game with a strong hand.
  if (Number(op[0]) >= 2) {
    if (Number(op[0]) >= 4 || t === 'N') return slamTry(c, t === 'N' ? 'S' : t) && x.hcp >= 19 ? '4N' : 'P'
    const l = room(t)
    if (op[0] === '2' && !over && x.hcp >= (n >= 2 ? 14 : 16)) return '2N'
    if (isMajor(t) && (x.hcp >= 16 || (n >= 2 && pts >= 15)) && l <= 4) return '4' + t
    if (!isMajor(t) && x.hcp >= 16 && x.len.every((_, i) => i === ix(t) || stopper(x.h[i])) && room('N') <= 3) return '3N'
    if (n >= 3 && l === Number(op[0]) + 1 && l <= 3) return l + t
    if (n >= 3 && isMajor(t) && l <= 4 && op[0] === '3' && (n >= 4 || !vul)) return '4' + t
    if (n >= 4 && isMajor(t) && !vul && l <= 4) return '4' + t
    return 'P'
  }

  // ---- they overcalled or doubled ----
  if (over || rho === 'X') {
    const o = over ? rho[1] : ''
    const lvl = over ? Number(rho[0]) : 0
    if (o === 'N') return x.hcp >= 9 ? 'X' : n >= 4 && pts >= 6 && room(t) === 2 ? '2' + t : 'P'
    if (rho === 'X') {
      if (n >= (isMajor(t) ? 4 : 5) && pts < 10) return isMajor(t) && n >= 5 && pts >= 5 ? '4' + t : pts >= 3 ? '3' + t : 'P'
      if (n >= 3 && isMajor(t) && pts >= 5 && pts <= 9) return '2' + t
      if (x.hcp >= 10) return 'XX'
      const s = byLength(x).find((q) => q !== t && x.len[ix(q)] >= (room(q) === 1 ? 4 : 6))
      if (s && x.hcp >= (room(s) === 1 ? 6 : 6)) return room(s) + s
      if (!isMajor(t) && n >= 4 && pts >= 6) return '2' + t
      return x.hcp >= 7 ? '1N' : 'P'
    }
    const need = isMajor(t) ? 3 : 4
    if (n >= need && isMajor(t)) {
      if (n >= 5 && x.hcp < 10 && pts >= 6 && room(t) <= 4) return '4' + t
      // A cue-bid of their suit: a raise with 10+.
      if (pts >= 10 && room(o) <= 3) return room(o) + o
      if (pts >= 13 && room(t) <= 4) return '4' + t
      if (n >= 4 && pts >= 3 && room(t) <= 3) return room(t) === 2 && pts >= 6 ? '2' + t : '3' + t
      if (pts >= 5 && room(t) === 2) return '2' + t
      if (pts >= 8 && room(t) === 3) return '3' + t
      return 'P'
    }
    const stop = stopper(x.h[ix(o)])
    const five = byLength(x).filter((s) => s !== t && s !== o && x.len[ix(s)] >= 5)[0]
    if (five) {
      const l = room(five)
      if ((l === 1 && x.hcp >= 6) || (l === 2 && x.hcp >= 10) || (l === 3 && x.hcp >= 12)) return l + five
    }
    const wanted = (['S', 'H'] as Suit[]).filter((s) => s !== t && s !== o)
    if (wanted.length && wanted.some((s) => x.len[ix(s)] >= 4) && x.hcp >= (lvl === 1 ? 6 : lvl === 2 ? 8 : 10) && lvl <= 4) return 'X'
    if (stop && x.hcp >= 13 && lvl <= 3) return '3N'
    if (stop && x.hcp >= 10 && room('N') === 2) return '2N'
    if (stop && x.hcp >= 7 && room('N') === 1) return '1N'
    if (!isMajor(t) && n >= 4) {
      if (pts >= 11 && room(o) <= 3) return room(o) + o
      if (pts >= (room(t) === 2 ? 6 : 8) && room(t) <= 3) return room(t) + t
    }
    if (x.hcp >= 10 && lvl <= 2) return 'X'
    return 'P'
  }

  // ---- they passed ----
  const short = [...ALL].reverse().find((s) => s !== t && x.len[ix(s)] <= 1)
  if (isMajor(t) && n >= 3) {
    // Bergen 3♣ from a good five; weaker hands jump to three of the major.
    const bergen = pts >= 6 || (pts === 5 && tops(x.h[ix(t)]) > 0)
    if (passed) {
      if (pts >= 10) return '2C'
      if (n >= 4 && bergen) return '3C'
    } else if (n >= 4) {
      if (pts >= 13 || x.hcp >= 12) {
        if (short && x.hcp >= 9 && x.hcp <= 14) {
          const l = room(short) + 2
          if (bidRank(l + short) < bidRank('4' + t)) return l + short
        }
        if (n >= 5 && x.hcp < 10) return '4' + t
        return '2N'
      }
      if (n >= 5 && x.hcp < 10 && pts >= 6) return '4' + t
      if (pts >= 10) return '3D'
      if (bergen) return '3C'
      if (pts >= 4 || (pts >= 2 && !vul)) return '3' + t
      return 'P'
    }
    if (n >= 4 && pts >= 3 && !bergen) return '3' + t
    if (pts >= 13 && !passed) {
      const side = byLength(x).find((s) => s !== t && x.len[ix(s)] >= (s === 'H' ? 5 : 4) && room(s) === 2)
      if (side) return '2' + side
      if (t === 'H' && x.len[0] >= 4) return '1S'
      return x.hcp <= 15 ? '3N' : '2C'
    }
    if (pts >= 11) return t === 'H' && x.len[0] >= 5 ? '1S' : '1N'
    if (pts >= 6 && x.hcp >= 4) return '2' + t
    return 'P'
  }
  if (x.hcp < 5 || (x.hcp < 6 && (isMajor(t) || !x.len.some((l, i) => i < 2 && l >= 5)))) return 'P'
  // Game values with a long suit of my own: 2/1 first.
  if (!passed && x.hcp >= 12 && t !== 'C') {
    const two = byLength(x).filter((s) => s !== t && room(s) === 2 && x.len[ix(s)] >= (s === 'H' ? 5 : 4))
    const spades = t !== 'S' ? x.len[0] : 0
    const hearts = t === 'D' ? x.len[1] : 0
    const major = Math.max(spades, hearts)
    if (two.length && (major < 4 || (x.len[ix(two[0])] >= 5 && x.len[ix(two[0])] > major)) && (isMajor(t) || x.len[ix(two[0])] >= 5 || n < 4)) return '2' + two[0]
  }
  const one = (['H', 'S', 'D'] as Suit[]).filter((s) => s !== t && x.len[ix(s)] >= 4 && room(s) === 1)
  const majors = one.filter(isMajor)
  if (one.length) {
    const longest = Math.max(...one.map((s) => x.len[ix(s)]))
    const pick = (list: Suit[]) => {
      const L = Math.max(...list.map((s) => x.len[ix(s)]))
      const top = list.filter((s) => x.len[ix(s)] === L)
      return L >= 5 && top.includes('S') ? 'S' : top.includes('H') ? 'H' : top[0]
    }
    if (majors.length && (x.hcp < 12 || Math.max(...majors.map((s) => x.len[ix(s)])) >= longest)) return '1' + pick(majors)
    if (longest >= 5 || x.hcp >= 12 || !x.bal) return '1' + pick(one)
  }
  if (!isMajor(t)) {
    // Inverted: the simple raise is the strong one.
    if (n >= (t === 'C' ? 5 : 4) && x.hcp >= 10 && !(x.bal && x.hcp <= 11 && n === 4)) return '2' + t
    if (n >= 5 && !x.bal && x.hcp <= 9) return '3' + t
    if (n >= 4 && x.hcp >= 16) return '2' + t
    return x.hcp >= 12 && x.hcp <= 16 ? '3N' : x.hcp >= 10 ? (x.hcp >= 17 ? '4N' : '2N') : '1N'
  }
  return passed && x.hcp >= 11 && x.bal ? '2N' : '1N'
}

/** Opener after a negative double. */
function overNegative(c: Ctx): string {
  const { x, calls } = c
  const room = (s: string) => cheapest(calls, s)
  const t = c.first!.call[1]
  const m = (['S', 'H'] as Suit[]).filter((s) => c.p.len[ix(s)] >= 4 && x.len[ix(s)] >= 4).sort((a, b) => x.len[ix(b)] - x.len[ix(a)])[0]
  if (m) {
    const pts = support(x, m)
    return Math.min(4, room(m) + (pts >= 19 ? 2 : pts >= 16 ? 1 : 0)) + m
  }
  const o = lastBid(calls)![1]
  if (!c.quiet) return 'P'
  if (x.bal && stopper(x.h[ix(o)])) return x.hcp >= 18 && room('N') <= 3 ? (room('N') === 1 ? '2N' : '3N') : room('N') <= 2 ? room('N') + 'N' : 'P'
  if (x.len[ix(t)] >= 6) return room(t) + (x.hcp >= 16 && room(t) < 3 ? 1 : 0) + t
  const second = byLength(x).find((s) => s !== t && s !== o && x.len[ix(s)] >= 4 && room(s) <= 3)
  if (second && (room(second) <= 2 || x.hcp >= 14)) return room(second) + second
  if (x.len[ix(o)] >= 4 && x.hcp >= 13) return 'P'
  return room(t) <= 3 ? room(t) + t : 'P'
}

/** Partner passed and they came in: act again with short length in their suit. */
function reopen(c: Ctx): string {
  const { x, calls } = c
  const last = lastBid(calls)!
  const o = last[1]
  const t = c.first!.call[1]
  if (c.theirs.at(-1) !== last || !c.their) return 'P'
  if (o !== 'N' && calls.at(-1) === 'P' && calls.at(-2) === 'P' && Number(last[0]) <= 2 && x.len[ix(o)] <= 2) return x.len[ix(t)] >= 6 && x.hcp < 15 && cheapest(calls, t) <= 2 ? '2' + t : 'X'
  if (x.len[ix(t)] >= 6 && long(x) >= 16 && cheapest(calls, t) <= 3) return cheapest(calls, t) + t
  if (o !== 'N' && x.hcp >= 17 && x.len[ix(o)] <= 2 && Number(last[0]) <= 3) return 'X'
  return 'P'
}

function rebid(c: Ctx, op: string): string {
  const { x, calls, pard, pTag } = c
  const t = op[1]
  const r = pard[0]
  const y = r[1]
  const room = (s: string) => cheapest(calls, s)
  const over = c.theirs.length > 0
  const rho = calls.at(-1)!
  if (Number(op[0]) !== 1) return pTag || c.p.forcing ? general(c) : 'P'
  if (pTag === 'cueR') {
    // A raise with 10+ by their suit.
    const pts = support({ ...x }, t)
    if (isMajor(t)) return pts >= 14 ? '4' + t : room(t) <= 4 ? room(t) + t : 'P'
    if (pts >= 14 && room('N') <= 3 && stopper(x.h[ix(y)])) return '3N'
    return room(t) + t
  }
  // Raised.
  if (y === t) {
    const pts = support({ ...x, len: x.len.map((l, i) => (i === ix(t) ? Math.max(l, 4) : l)) }, t)
    const lvl = Number(r[0])
    if (lvl >= 4) return 'P'
    if (isMajor(t)) {
      if (lvl === 3) return pts >= (pTag === 'pre3' || over ? 19 : 14) ? '4' + t : 'P'
      if (pts >= 19 && room(t) <= 4) return '4' + t
      if (over && !c.quiet && room(t) === 3 && isBid(rho) && bidRank(rho) === bidRank('3' + t) - 1 && pts >= 17) return 'X'
      if (pts >= 17 && room(t) <= 3) return '3' + t
      return over && x.len[ix(t)] >= 6 && room(t) <= 3 ? room(t) + t : 'P'
    }
    if (pTag === 'inv') {
      if (x.bal) return x.hcp >= 18 ? '3N' : '2N'
      const side = byLength(x).find((s) => s !== t && x.len[ix(s)] >= 4 && room(s) <= 2)
      return x.hcp >= 14 && side ? '2' + side : '3' + t
    }
    if (x.bal && x.hcp >= 18 && room('N') <= 3) return '3N'
    if (lvl === 2 && x.hcp >= 16 && room('N') === 2 && x.bal) return '2N'
    return 'P'
  }
  if (y === 'N') {
    const lvl = Number(r[0])
    if (lvl >= 3) return x.len[ix(t)] >= 6 && isMajor(t) ? '4' + t : general(c, 'P')
    if (lvl === 2) {
      if (isMajor(t) && x.len[ix(t)] >= 6) return x.hcp >= 13 ? '4' + t : '3' + t
      return x.hcp >= 14 ? general(c, '3N') : 'P'
    }
    if (x.len[ix(t)] >= 6) return room(t) > 3 ? 'P' : long(x) >= 19 && isMajor(t) ? '4' + t : (long(x) >= 16 ? 3 : room(t)) + t
    if (x.bal) return x.hcp >= 18 && room('N') === 2 ? '2N' : 'P'
    const low = ALL.filter((s) => ix(s) > ix(t) && x.len[ix(s)] >= 4).sort((a, b) => x.len[ix(b)] - x.len[ix(a)])[0]
    if (low && room(low) <= 2) return (x.hcp >= 19 ? room(low) + 1 : room(low)) + low
    if (x.hcp >= 17 && !isMajor(t)) return '2N'
    return 'P'
  }
  // Partner bid a new suit.
  const fit = x.len[ix(y)]
  const lvl = Number(r[0])
  if (over || rho === 'X') {
    // A support double: exactly three.
    if (lvl === 1 && isMajor(y) && fit === 3 && (rho === 'X' || (isBid(rho) && bidRank(rho) < bidRank('2' + y)))) return rho === 'X' ? 'XX' : isBid(rho) && rho[1] !== 'N' ? 'X' : 'P'
  }
  if (c.gf && lvl === 2) {
    // 2/1: no hurry, game is certain.
    if (isMajor(y) && fit >= 3) return x.hcp >= 14 ? '3' + y : '4' + y
    if (x.len[ix(t)] >= 6) return room(t) + t
    const side = byLength(x).find((s) => s !== t && s !== y && x.len[ix(s)] >= 4 && (room(s) === 2 ? ix(s) > ix(t) || x.hcp >= 15 : x.hcp >= 16 && room(s) === 3))
    if (side) return room(side) + side
    if (fit >= 4) return room(y) + y
    if (x.bal || fit <= 2) {
      if (x.hcp >= 18 && room('N') <= 3) return '3N'
      if (room('N') === 2) return '2N'
    }
    return isMajor(t) ? room(t) + t : room('N') + 'N'
  }
  if (fit >= 4 || (fit === 3 && lvl === 2 && isMajor(y))) {
    const pts = support(x, y)
    if (lvl === 1) {
      const to = pts >= 19 ? 4 : pts >= 16 ? 3 : 2
      return Math.max(room(y), isMajor(y) || to < 4 ? to : 3) + y
    }
    return isMajor(y) ? (pts >= 15 ? 4 : room(y)) + y : room(y) + y
  }
  if (lvl === 1) {
    if (x.len[0] >= 4 && room('S') === 1) return (x.hcp >= 19 ? '2' : '1') + 'S'
    if (x.len[1] >= 4 && room('H') === 1 && t !== 'H') return (x.hcp >= 19 ? '2' : '1') + 'H'
    if (x.bal && room('N') <= 2 && (!over || stopper(x.h[ix(c.theirs.at(-1)![1])]))) {
      if (x.hcp >= 18) return room('N') === 1 ? '2N' : '3N'
      if (room('N') === 1) return '1N'
    }
    if (x.len[ix(t)] >= 6) {
      const q = long(x)
      if (q >= 19 && isMajor(t)) return '4' + t
      return (q >= 16 ? Math.max(3, room(t)) : room(t)) + t
    }
    for (const s of byLength(x).filter((s) => s !== t && s !== y && x.len[ix(s)] >= 4)) {
      const l = room(s)
      const reverse = l === 2 && ix(s) < ix(t)
      if (l === 1 || (l === 2 && (!reverse || x.hcp >= 17))) return (x.hcp >= 19 && !reverse ? l + 1 : l) + s
    }
    if (over) return 'P'
    if (fit === 3 && isMajor(y)) return '2' + y
    if (x.len[ix(t)] >= 5) return room(t) + t
    return room('N') === 1 ? '1N' : 'P'
  }
  // A new suit at the two level that doesn't force to game (they came in, or partner had passed).
  if (!c.p.forcing) return fit <= 1 && x.len[ix(t)] >= 6 ? room(t) + t : general(c)
  if (x.len[ix(t)] >= 6) return (x.hcp >= 16 ? Math.max(3, room(t)) : room(t)) + t
  const second = byLength(x).find((s) => s !== t && s !== y && x.len[ix(s)] >= 4 && room(s) <= 3 && (ix(s) > ix(t) || x.hcp >= 16))
  if (second) return room(second) + second
  if (x.bal && room('N') <= 3) return x.hcp >= 15 ? '3N' : room('N') + 'N'
  if (fit === 3 && x.hcp >= 14) return room(y) + y
  return room(t) + t
}

/** Responder's second bid. */
function second(c: Ctx): string {
  const { x, calls, mine, pard, first } = c
  const m = mine[0][1]
  const r = pard[1]
  const op = first!.call
  const room = (s: string) => cheapest(calls, s)
  if (c.gf || c.trump || c.theirs.length || op[0] !== '1' || mine[0][0] !== '1' || m === 'N') return general(c)
  if (r === '1N') {
    const L = x.len[ix(m)]
    const pts = long(x)
    if (isMajor(m) && pts >= 11) {
      const o = other(m)
      if (L === 5 || (x.len[ix(o)] >= 4 && L >= 4)) return '2C'
      if (L >= 6) return pts >= 13 ? '4' + m : '3' + m
    }
    if (isMajor(m) && (L >= 6 || (L === 5 && !x.bal))) return '2' + m
    if (x.hcp >= 18) return x.hcp >= 20 ? '6N' : '4N'
    return x.hcp >= 13 ? '3N' : x.hcp >= 11 ? '2N' : 'P'
  }
  // Three suits bid, game values and nothing clear to say: the fourth.
  if (r[1] !== 'N' && r[1] !== op[1] && r[1] !== m && Number(r[0]) <= 2) {
    const four = ALL.find((s) => ![op[1], m, r[1]].includes(s))!
    const pts = support(x, r[1])
    if (x.len[ix(r[1])] >= 4 && isMajor(r[1])) return pts >= 13 ? '4' + r[1] : pts >= 11 && room(r[1]) === 3 ? '3' + r[1] : general(c)
    if (x.hcp >= 12 && (!(stopper(x.h[ix(four)]) && x.bal) || (isMajor(m) && x.len[ix(m)] >= 5)) && room(four) >= 2 && room(four) <= 3) return room(four) + four
    if (x.hcp >= 12 && stopper(x.h[ix(four)]) && x.hcp <= 16) return '3N'
    if (x.hcp >= 10 && x.hcp < 12 && stopper(x.h[ix(four)]) && room('N') <= 2) return '2N'
  }
  return general(c)
}

// ---- over our notrump ----

function ntResponder(c: Ctx, op: string): string {
  const { x, mine, pard, calls } = c
  const up = op === '1N' ? 2 : 3
  const after2C = c.first!.call === '2C'
  const [inv, game, slamAt] = op === '1N' ? [8, 10, 16] : after2C ? [99, 2, 10] : [99, 4, 12]
  const [S, H] = x.len
  const asked = after2C ? mine.slice(1) : mine
  if (!asked.length) {
    if (S >= 5 || H >= 5) {
      const m = S > H || (S === H && x.hcp >= game) ? 'S' : 'H'
      const L = x.len[ix(m)]
      // Texas: six cards and a game, or key cards after it.
      if (L >= 6 && S + H <= 9 && ((x.hcp + L - 5 >= game && x.hcp + L - 5 < slamAt - 1) || x.hcp + L - 5 >= slamAt)) return m === 'H' ? '4D' : '4H'
      return up + (m === 'S' ? 'H' : 'D')
    }
    if ((S === 4 || H === 4) && x.hcp >= Math.min(inv, game)) return Math.min(...x.len) === 3 && x.hcp >= game ? '3N' : up + 'C'
    // Weak with a long minor: play there.
    const minor = x.len[3] > x.len[2] ? 'C' : 'D'
    if (up === 2 && x.len[ix(minor)] >= 6 && (x.hcp < inv - 1 || x.hcp >= 12)) return minor === 'C' ? '2S' : '2N'
    if (x.hcp >= slamAt + 2) return '6N'
    if (x.hcp >= slamAt) return '4N'
    // Puppet: partner may have five.
    if (x.hcp >= game && Math.max(S, H) === 3 && Math.min(...x.len) <= 2) return '3C'
    if (x.hcp >= game || (x.hcp >= game - 1 && x.len.some((l) => l >= 6))) return '3N'
    if (x.hcp >= inv) return up + 'C'
    return 'P'
  }
  const last = pard.at(-1)!
  if (asked.length > 1) return general(c)
  if (asked[0] === '3C') {
    // Puppet answered.
    const m = last[1]
    if (isMajor(m)) return x.len[ix(m)] >= 3 ? (slamTry(c, m) ?? '4' + m) : '3N'
    return last === '3N' ? (x.hcp >= slamAt ? '4N' : 'P') : '3N'
  }
  if (asked[0] === up + 'C') {
    const m = last[1]
    if (isMajor(m) && x.len[ix(m)] >= 4) {
      const pts = support(x, m)
      if (pts >= slamAt + 1) return '4N'
      return (pts >= game || up === 3 ? '4' : '3') + m
    }
    if (x.hcp >= slamAt) return '4N'
    return x.hcp >= game || up === 3 ? '3N' : '2N'
  }
  if (/^4[DH]$/.test(asked[0])) return x.hcp + 1 >= slamAt ? '4N' : 'P'
  if (up === 2 && (asked[0] === '2S' || asked[0] === '2N')) return x.hcp >= 10 ? '3N' : 'P'
  // After a transfer.
  const m = asked[0][1] === 'D' ? 'H' : 'S'
  const L = x.len[ix(m)]
  const pts = x.hcp + (L >= 6 ? 2 : 0)
  if (last[1] !== m) return general(c)
  if (L >= 6 && pts >= game) return '4' + m
  if (Number(last[0]) > up && pts >= 5) return '4' + m
  if (x.hcp >= slamAt) return '4N'
  const side = byLength(x).find((s) => s !== m && x.len[ix(s)] >= 4 && !(s === 'S' && m === 'H'))
  if (up === 2 && pts >= 11 && side && x.len[ix(side)] + L >= 10 && cheapest(calls, side) <= 3) return cheapest(calls, side) + side
  if (x.hcp >= game) return '3N'
  if (up === 2 && L >= 6 && pts >= inv) return '3' + m
  if (up === 2 && x.hcp >= inv) return '2N'
  return 'P'
}

function ntOpener(c: Ctx, op: string): string {
  const { x, pard, mine } = c
  const up = op === '1N' ? 2 : 3
  const max = op === '1N' ? x.hcp === 17 || (x.hcp === 16 && Math.max(...x.len) >= 5) : x.hcp >= (c.first!.call === '2C' ? 24 : 21)
  const answers = pard.filter((b) => !(c.first!.call === '2C' && b === '2D'))
  const r = answers.at(-1)
  if (!r) return 'P'
  if (answers.length === 1) return r === '4N' ? (max ? '6N' : 'P') : c.p.forcing ? general(c) : 'P'
  const tr = answers[0] === up + 'D' ? 'H' : answers[0] === up + 'H' ? 'S' : null
  const fit = tr ? x.len[ix(tr)] : 0
  if (r === '2N') return tr && fit >= 3 ? (max ? '4' : '3') + tr : max ? (!tr && mine.at(-1) === '2H' && x.len[0] >= 4 ? '3S' : '3N') : 'P'
  if (r === '3N') {
    if (tr && fit >= 3) return '4' + tr
    // Stayman showed the other major: with both, that one.
    if (answers[0] === up + 'C' && x.len[0] >= 4 && mine.at(-1) === up + 'H') return '4S'
    return 'P'
  }
  if (r === '4N') return max ? (tr && fit >= 3 ? '6' + tr : '6N') : 'P'
  if (r[0] === '3' && isMajor(r[1]) && up === 2 && c.trump === r[1]) return max || x.hcp >= 16 ? '4' + r[1] : 'P'
  // A second suit after the transfer.
  if (tr && r[1] !== 'N' && c.p.forcing) return fit >= 3 ? (x.hcp >= 16 && cheapest(c.calls, tr) === 3 ? '3' : '4') + tr : '3N'
  return general(c, 'P')
}

// ---- later rounds ----

/** The suit our side agreed, or the best one we know of (8 cards between us). */
function fitOf(c: Ctx): { suit: Suit; n: number } | null {
  const all = ALL.map((s) => ({ suit: s, n: c.x.len[ix(s)] + c.p.len[ix(s)] }))
  if (c.trump) return all[ix(c.trump)]
  // Partner showing nothing in the suit is no fit, unless my own suit plays alone.
  const ok = all.filter((f) => !c.their.includes(f.suit) && ((f.n >= 8 && c.p.len[ix(f.suit)] > 0) || c.x.len[ix(f.suit)] >= 7 || (c.x.len[ix(f.suit)] === 6 && c.p.balanced)))
  return ok.sort((a, b) => Number(isMajor(b.suit)) - Number(isMajor(a.suit)) || b.n - a.n)[0] ?? null
}

/** Add my hand to what partner showed and stop where it belongs. `game` = the bid if no slam. */
function general(c: Ctx, game?: string): string {
  const { x, calls, p, pard, mine, theirs, gf } = c
  const last = lastBid(calls)!
  const theyBid = theirs.at(-1) === last
  const fit = fitOf(c)
  const pts = fit ? Math.max(x.hcp, support(x, fit.suit)) : long(x)
  const lo = pts + p.min
  const hi = pts + Math.min(p.max, 24)
  const room = (s: string) => cheapest(calls, s)
  const partnerLast = pard.at(-1)
  const iAmLimited = c.shown[c.me].max < 37
  const isGame = (b: string) => b[0] >= '5' || (b[0] === '4' && isMajor(b[1])) || b === '3N' || b === '4N'
  const overGame = !theyBid && isGame(last)

  // Slam: ask for key cards with a fit, or go by points in notrump.
  if (fit && lo >= 33 && (isMajor(fit.suit) || lo >= 34) && !game?.startsWith('P')) {
    const ask = slamTry(c, fit.suit)
    if (ask && (c.trump || c.our.at(-1) === fit.suit || partnerLast?.[1] === fit.suit)) return ask
    if (!c.trump && gf && room(fit.suit) <= (isMajor(fit.suit) ? 3 : 4) && !overGame) return room(fit.suit) + fit.suit
  }
  if (!fit && x.bal && x.hcp + p.min >= 33 && room('N') <= 6 && !mine.some((b) => b[0] >= '6')) return '6N'
  if (Number(last[0]) >= 5 && !theyBid) return 'P'
  if (game === 'P') return 'P'
  if (game) return game

  const stopped = [...c.their].every((s) => stopper(x.h[ix(s)]))
  // Partner chose a game: leave it, or put a notrump game back into a known major fit.
  if (partnerLast && !theyBid && isGame(partnerLast) && !p.forcing) {
    if (partnerLast === '3N') return fit && isMajor(fit.suit) && fit.n >= 8 && !x.bal && room(fit.suit) === 4 ? '4' + fit.suit : 'P'
    return 'P'
  }

  if ((gf || lo >= 25) && !overGame) {
    if (fit && isMajor(fit.suit) && room(fit.suit) <= 4) {
      // Slow with extras: agree the suit below game first.
      if (gf && !c.trump && lo >= 30 && room(fit.suit) <= 3) return '3' + fit.suit
      return '4' + fit.suit
    }
    if (gf && !theyBid && !(fit && lo >= 30)) {
      // Room to look for a better game: support with three, a six-card suit, a new suit.
      const three = ALL.find((s) => isMajor(s) && p.len[ix(s)] >= 5 && x.len[ix(s)] >= 3 && room(s) <= 3)
      if (three) return '3' + three
      const own = byLength(x).find((s) => isMajor(s) && x.len[ix(s)] >= 6 && room(s) <= 3 && c.shown[c.me].len[ix(s)] < 6)
      if (own) return room(own) + own
    }
    const unstopped = gf && [...ALL].filter((s) => !c.our.includes(s) && !stopper(x.h[ix(s)]) && !p.balanced).length > 0
    if (stopped && room('N') <= 3 && !(unstopped && fit && fit.n >= 9 && lo >= 28)) return '3N'
    if (fit && lo >= 28 && room(fit.suit) <= 5) return '5' + fit.suit
    if (fit && room(fit.suit) <= 4) return room(fit.suit) + fit.suit
    if (gf && !theyBid) {
      if (room('N') <= 3) return '3N'
      const s = [...ALL].sort((a, b) => x.len[ix(b)] + p.len[ix(b)] - x.len[ix(a)] - p.len[ix(a)])[0]
      return room(s) <= 5 ? Math.max(room(s), isMajor(s) ? 4 : 5) + s : 'P'
    }
  }
  if (theyBid) {
    // We had a game: don't sell out undoubled.
    if (gf && Number(last[0]) >= 3) {
      if (fit && fit.n >= 10 && room(fit.suit) <= 5 && calls.at(-1) !== 'P') return room(fit.suit) + fit.suit
      if (calls.at(-1) !== 'P') return x.len[ix(last[1])] >= 3 || last[1] === 'N' ? 'X' : 'P'
      return 'X'
    }
    // Compete to the level of our trumps; double them when we clearly have the points.
    const l = fit ? room(fit.suit) : 9
    if (c.trump && isMajor(c.trump) && l === 3 && last[1] !== 'N' && bidRank(last) === bidRank('3' + c.trump) - 1 && hi >= 26 && lo >= 23 && !iAmLimited) return 'X'
    if (fit && l <= 3 && l <= fit.n - 6 && lo >= 17) return l + fit.suit
    if (lo >= 24 && Number(last[0]) >= 4 && last[1] !== 'N') return 'X'
    if (c.p.forcing && c.quiet && c.pTag !== 'pen') return fit && l <= 4 ? l + fit.suit : 'P'
    return 'P'
  }
  if (c.pTag === 'maxX') return 'P'
  const mustBid = p.forcing && c.quiet
  // Invite when partner's best is enough and my own hand isn't told yet.
  if (hi >= 25 && lo >= 22 && !overGame) {
    if (fit && isMajor(fit.suit) && room(fit.suit) <= 3 && partnerLast !== '3' + fit.suit) return '3' + fit.suit
    if ((!fit || !isMajor(fit.suit)) && stopped && room('N') <= 2 && partnerLast !== '2N') return lo >= 23 || room('N') === 2 ? '2N' : '1N'
    if (partnerLast && /^(2N|3[HS])$/.test(partnerLast) && lo >= 24) {
      if (fit && isMajor(fit.suit)) return '4' + fit.suit
      if (partnerLast === '2N') return '3N'
    }
  }
  // Preference: partner's first suit when it fits better than the last one.
  if (partnerLast && partnerLast[1] !== 'N' && !overGame && !(iAmLimited && fit && fit.suit === partnerLast[1])) {
    const here = x.len[ix(partnerLast[1])] + p.len[ix(partnerLast[1])]
    const better = ALL.filter((s) => s !== partnerLast[1] && p.len[ix(s)] >= 4 && room(s) <= Number(last[0]) + (ix(s) < ix(last[1]) ? 0 : 1) && room(s) <= 3)
      .map((s) => ({ s, n: x.len[ix(s)] + p.len[ix(s)] }))
      .sort((a, b) => b.n - a.n)[0]
    if (better && better.n >= 7 && better.n > here && !(here >= 8)) return room(better.s) + better.s
    const own = byLength(x)[0]
    if (here < 7 && x.len[ix(own)] >= 6 && room(own) <= 3 && !mustBid) return room(own) + own
    if (here < 7 && room('N') === 1) return '1N'
  }
  if (mustBid && !overGame) {
    if (fit && room(fit.suit) <= 4) return room(fit.suit) + fit.suit
    if (room('N') <= 3 && stopped) return room('N') + 'N'
    const own = byLength(x).filter((s) => !c.their.includes(s))[0]
    return room(own) + own
  }
  return 'P'
}

// ---- the other side opened ----

function defend(c: Ctx): string {
  const { x, calls, mine, pard, theirs, vul, first, pTag } = c
  const last = lastBid(calls)!
  const op = first!.call
  const t = theirs.at(-1)![1]
  const lvl = Number(last[0])
  const room = (s: string) => cheapest(calls, s)
  const partnerX = calls.some((b, i) => b === 'X' && (calls.length - i) % 4 === 2 && c.tags[i] !== 'ldd')
  const iX = calls.some((b, i) => b === 'X' && (calls.length - i) % 4 === 0 && c.tags[i] !== 'ldd')
  const iCalled = mine.length > 0 || iX
  const theySilent = theirs.length === 1 && c.quiet

  // Our 1NT overcall: the same answers as over an opening.
  if (mine[0] === '1N' && pard.length && theySilent) return ntOpener(c, '1N')
  if (pard[0] === '1N' && !iX && !partnerX && theySilent && !(pard.length === 1 && c.p.max <= 14 && x.hcp < 11 && x.hcp >= 8)) return ntResponder(c, '1N')

  // ---- partner hasn't acted ----
  if (!pard.length && !partnerX) {
    if (iCalled) {
      // Partner silent: a second bid only with real extras.
      if (iX && x.hcp >= 17 && theirs.at(-1) === last && lvl <= 3 && c.their.length === 1 && x.len[ix(c.their)] <= 2 && c.p.max > 0 && lvl <= 2) return 'X'
      return 'P'
    }
    const suits = byLength(x)
    const s = suits.find((q) => !c.their.includes(q)) ?? suits[0]
    const L = x.len[ix(s)]
    const [S, H, D, C] = x.len
    const direct = theirs.length === 1
    const passout = calls.at(-1) === 'P' && calls.at(-2) === 'P'
    const good = goodSuit(x.h[ix(s)])
    if (op === '1N' && direct) {
      // Multi-Landy.
      const M = Math.max(S, H)
      const m = Math.max(D, C)
      const have = x.hcp >= (vul ? 10 : 8)
      if (M >= 6 && have) return '2D'
      if (S + H >= 9 && Math.min(S, H) >= 4 && have) return '2C'
      if (M === 5 && m >= 4 && have && x.hcp >= 9) return S === 5 ? '2S' : '2H'
      if (m >= 5 && M === 4 && x.hcp >= 11) return 'X'
      if (m >= 7 && good && x.hcp >= 8) return '3' + s
      return 'P'
    }
    if (op === '2C' && direct) {
      if (S >= 4 && H >= 4 && S + H >= 9 && calls.at(-1) === '2C') return 'X'
      if (D >= 5 && C >= 5 && !vul) return '2N'
      if (L >= 6 && good && room(s) <= 3 && !vul) return room(s) + s
      return 'P'
    }
    if (last[1] === 'N') return 'P'
    const unbid = ALL.filter((q) => !c.their.includes(q))
    if (x.bal && stopper(x.h[ix(t)]) && lvl <= 3) {
      if (passout && lvl === 1 && x.hcp >= 11 && x.hcp <= 14) return '1N'
      if (x.hcp >= 15 && x.hcp <= 18 && room('N') <= 2) return room('N') + 'N'
      if (x.hcp >= 17 && x.hcp <= 21 && room('N') === 3) return '3N'
    }
    // Two suits.
    if (direct && lvl === 1) {
      const [a, b] = twoLowest(t)
      if (x.len[ix(a)] >= 5 && x.len[ix(b)] >= 5 && x.hcp >= (vul ? 9 : 6) && (x.hcp <= 12 || x.hcp >= 16) && !passout) return '2N'
    }
    if (direct && lvl >= 2 && lvl <= 3 && Number(op[0]) >= 2 && x.hcp >= 13) {
      if (isMajor(t) ? x.len[ix(other(t))] >= 5 && Math.max(D, C) >= 5 : S >= 5 && H >= 5) return lvl + 1 + t
    }
    // Takeout double: short in their suit and support for the others, or too strong to overcall.
    const o = op[1]
    const short = x.len[ix(o)] <= 2 && unbid.every((q) => x.len[ix(q)] >= 3) && unbid.some((q) => isMajor(q) && x.len[ix(q)] >= 4)
    const need = (lvl <= 2 ? (x.len[ix(o)] <= 1 ? 11 : 12) : lvl === 3 ? 13 : 15) - (passout && lvl <= 2 ? 2 : 0)
    if (lvl <= 4 && ((short && x.hcp >= need) || x.hcp >= Math.max(18, need + 3))) if (!(L >= 5 && isMajor(s) && x.hcp < 17 && x.len[ix(s)] > 5)) if (!(L >= 5 && isMajor(s) && x.hcp < 17 && room(s) === 1)) return 'X'
    if (L >= 5) {
      const l = room(s)
      if (direct && x.hcp >= 5 && x.hcp <= 10 && L >= 6 && (good || !vul)) {
        // Weak jump.
        const j = L >= 7 ? 3 : 2
        if (j > l && !passout && !(x.hcp >= 9 && l === 1 && L === 6 && good)) return j + s
      }
      if (l === 1 && x.hcp >= (vul ? 9 : 8) && (good || x.hcp >= 10 || !vul)) return '1' + s
      if (l === 2 && x.hcp >= (passout ? 9 : 12) && (L >= 6 || good || x.hcp >= 14)) return '2' + s
      if (l === 2 && x.hcp >= 11 && L >= 6 && good) return '2' + s
      if (l === 3 && x.hcp >= 13 && good && (L >= 6 || x.hcp >= 15)) return '3' + s
      if (l === 4 && isMajor(s) && x.hcp >= 14 && L >= 6 && good) return '4' + s
    }
    return 'P'
  }

  // ---- partner doubled for takeout ----
  if (partnerX && !pard.length && !mine.length && !iX) {
    const free = calls.at(-1) !== 'P' && calls.at(-1) !== 'X'
    if (pTag === 'pen' || pTag === 'ldd') return 'P'
    const best = byLength(x)
      .filter((s) => !c.their.includes(s))
      .sort((a, b) => x.len[ix(b)] + (isMajor(b) ? 0.6 : 0) - x.len[ix(a)] - (isMajor(a) ? 0.6 : 0))[0]
    // Long good trumps behind them: play for penalties.
    if (!free && x.len[ix(t)] >= 5 && goodSuit(x.h[ix(t)]) && x.hcp >= 6) return 'P'
    if (free && x.hcp < 6) return 'P'
    if (!best) return stopper(x.h[ix(t)]) ? room('N') + 'N' : 'P'
    const pts = x.hcp + Math.max(0, x.len[ix(best)] - 4)
    const l = room(best)
    if (isMajor(best) && pts >= 12 && l <= 4 && x.len[ix(best)] >= 5) return '4' + best
    if (x.hcp >= 12 && room(t) <= 3 && t !== 'N' && isMajor(best)) return room(t) + t
    if (stopper(x.h[ix(t)]) && x.len[ix(best)] <= 4 && !isMajor(best)) {
      if (x.hcp >= 13 && room('N') <= 3) return '3N'
      if (x.hcp >= 7 && room('N') <= 2) return (x.hcp >= 11 ? 2 : room('N')) + 'N'
    }
    if (l > 4) return 'P'
    if (pts >= 9 && l <= 2) return l + 1 + best
    if (pts >= 12 && stopper(x.h[ix(t)]) && room('N') <= 3) return '3N'
    return l + best
  }

  // ---- partner overcalled ----
  if (pard.length === 1 && !iCalled && !partnerX) {
    const s = pard[0][1]
    if (s === 'N') return x.hcp >= 9 && room('N') <= 3 && c.p.min >= 15 ? '3N' : 'P'
    const n = x.len[ix(s)]
    const pts = support(x, s)
    const l = room(s)
    const weak = c.p.max <= 10
    if (weak) {
      if (n >= 2 && x.hcp >= 15 && isMajor(s) && l <= 4) return '4' + s
      if (n >= 3 && l <= 3 && pts >= 6) return l + s
      return n >= 4 && isMajor(s) && l === 4 && !vul ? '4S'.replace('S', s) : 'P'
    }
    if (n >= 3) {
      if (isMajor(s) && pts >= 15 && l <= 4) return '4' + s
      if (pts >= 10 && t !== 'N' && room(t) <= 3 && l <= 3) return room(t) + t
      if (n >= 5 && isMajor(s) && l <= 4 && !vul) return '4' + s
      if (n >= 4 && l === 2 && pts <= 9 && pts >= 3 && Number(pard[0][0]) === 1) return pts >= 7 ? '2' + s : '3' + s
      if (pts >= 6 && l <= 2) return l + s
      if (n >= 4 && l === 3 && pts >= 6) return '3' + s
      if (pts >= 11 && l <= 3) return '3' + s
      return 'P'
    }
    const stop = [...c.their].every((q) => stopper(x.h[ix(q)]))
    const own = byLength(x)[0]
    if (x.len[ix(own)] >= 5 && own !== s && !c.their.includes(own) && x.hcp >= (room(own) === 1 ? 8 : 10) && room(own) <= 2) return room(own) + own
    if (stop) {
      if (x.hcp >= 16 && room('N') <= 3) return '3N'
      if (x.hcp >= 13 && room('N') <= 2) return '2N'
      if (x.hcp >= 9 && room('N') === 1) return '1N'
    }
    return 'P'
  }
  // Partner raised by a cue-bid, or doubled: show the hand.
  if (pTag === 'cueR' && c.quiet) {
    const s = c.trump!
    const pts = support({ ...x, len: x.len.map((v, i) => (i === ix(s) ? Math.max(4, v) : v)) }, s)
    if (isMajor(s)) return pts >= 14 ? '4' + s : room(s) + s
    if (pts >= 15 && [...c.their].every((q) => stopper(x.h[ix(q)])) && room('N') <= 3) return '3N'
    return room(s) + s
  }
  if (pTag === 'cueX' && c.quiet) {
    const best = byLength(x).filter((s) => !c.their.includes(s)).sort((a, b) => x.len[ix(b)] + (isMajor(b) ? 1 : 0) - x.len[ix(a)] - (isMajor(a) ? 1 : 0))[0]
    return Math.min(room(best) + (x.hcp >= 15 && room(best) < (isMajor(best) ? 4 : 3) ? 1 : 0), 5) + best
  }
  // Partner answered my double: the points I haven't shown.
  if (iX && !mine.length && pard.length) {
    const s = pard.at(-1)![1]
    if (s !== 'N') {
      const pts = support(x, s)
      const l = room(s)
      if (x.len[ix(s)] >= 3 && last === pard.at(-1)) {
        const need = 25 - c.p.min
        if (pts >= Math.min(20, need) && isMajor(s) && l <= 4) return '4' + s
        if (pts >= Math.min(17, need - 3) && l <= 3) return l + s
      }
      // Too strong to overcall: now my own suit.
      const own = byLength(x)[0]
      if (x.hcp >= 17 && x.len[ix(own)] >= 5 && own !== s && !c.their.includes(own) && room(own) <= 3 && x.len[ix(s)] < 4) return room(own) + own
      if (x.bal && x.hcp >= 18 && [...c.their].every((q) => stopper(x.h[ix(q)])) && room('N') <= 2 && last === pard.at(-1)) return room('N') + 'N'
    }
    return general(c)
  }
  return general(c)
}
