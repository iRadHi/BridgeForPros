/**
 * What an auction says about each hand, read with plain natural meanings: points (HCP) and suit
 * lengths. Used to deal the hands a question hides so they fit the bidding.
 *
 * Only standard natural bids are read. Calls that are often conventional are skipped: both
 * partners' bids after a 1NT/2NT/2♣ opening (Stayman, transfers, relays), cue-bids of the
 * opponents' suit, a side's bids once it agreed a suit (control bids, slam tries), doubles and
 * redoubles. Point ranges are kept a little wide, since players open and respond lighter.
 */
import { SEATS, type Seat } from './board'

const SUIT = 'SHDC'

export interface HandLimits {
  hcp: [number, number]
  /** Fewest / most cards in each suit, in order ♠♥♦♣. */
  min: number[]
  max: number[]
  balanced?: boolean
}

const HCP: Record<string, number> = { A: 4, K: 3, Q: 2, J: 1 }
export const hcpOf = (hand: string[]) => [...hand.join('')].reduce((n, r) => n + (HCP[r] ?? 0), 0)

/** 4-3-3-3, 4-4-3-2 or 5-3-3-2. */
const isBalanced = (hand: string[]) =>
  ['4333', '4432', '5332'].includes(
    hand
      .map((h) => h.length)
      .sort((a, z) => z - a)
      .join(''),
  )

export function fitsLimits(hand: string[], l: HandLimits): boolean {
  const p = hcpOf(hand)
  if (p < l.hcp[0] || p > l.hcp[1]) return false
  if (hand.some((h, i) => h.length < l.min[i] || h.length > l.max[i])) return false
  return !l.balanced || isBalanced(hand)
}

/** Limits on each seat that made a natural call; seats with nothing to read are left out. */
export function auctionLimits(dealer: Seat, calls: string[]): Partial<Record<Seat, HandLimits>> {
  const out: Partial<Record<Seat, HandLimits>> = {}
  const lim = (s: Seat) => (out[s] ??= { hcp: [0, 37], min: [0, 0, 0, 0], max: [13, 13, 13, 13] })
  const points = (s: Seat, lo: number, hi: number) => {
    const l = lim(s)
    l.hcp = [Math.max(l.hcp[0], lo), Math.min(l.hcp[1], hi)]
  }
  const length = (s: Seat, strain: string, n: number) => {
    const l = lim(s)
    const i = SUIT.indexOf(strain)
    l.min[i] = Math.max(l.min[i], n)
  }
  const balanced = (s: Seat) => {
    const l = lim(s)
    l.balanced = true
    l.min = l.min.map((n) => Math.max(n, 2))
    l.max = l.max.map((n) => Math.min(n, 5))
  }

  /** Points, plus a balanced hand or a suit of at least n cards. */
  const shows = (s: Seat, lo: number, hi: number, shape: string, n = 0) => {
    points(s, lo, hi)
    if (shape === 'balanced') balanced(s)
    else length(s, shape, n)
  }

  const seatAt = (i: number) => SEATS[(SEATS.indexOf(dealer) + i) % 4]
  const partner = (s: Seat) => SEATS[(SEATS.indexOf(s) + 2) % 4]
  const bids: Partial<Record<Seat, string[]>> = {}
  const bidBy = (s: Seat) => bids[s] ?? []
  let opener: Seat | null = null
  let opening = ''
  /** Seats whose side has agreed a suit (both partners bid it). */
  const agreed = new Set<Seat>()

  calls.forEach((c, i) => {
    const s = seatAt(i)
    const mine = bidBy(s)
    const firstCall = calls.slice(0, i).every((_, j) => seatAt(j) !== s)
    if (c === 'P') {
      // Pass before anyone opened: no opening hand.
      if (!opener) points(s, 0, 11)
      // Pass of partner's one-of-a-suit opening, with no bid in between: too weak to respond.
      else if (opener === partner(s) && firstCall && /^1[CDHS]$/.test(opening) && calls[i - 1] === 'P')
        points(s, 0, 5)
      return
    }
    if (c === 'X' || c === 'XX') return
    const level = Number(c[0])
    const strain = c[1]
    const theirs = [...bidBy(nextOf(s)), ...bidBy(partner(nextOf(s)))]
    const cue = strain !== 'N' && theirs.some((b) => b[1] === strain)
    const partnerHas = strain !== 'N' && bidBy(partner(s)).some((b) => b[1] === strain)
    bids[s] = [...mine, c]
    if (cue || agreed.has(s)) return
    if (partnerHas) {
      agreed.add(s)
      agreed.add(partner(s))
    }

    if (!opener) {
      opener = s
      opening = c
      if (c === '1N') shows(s, 15, 17, 'balanced')
      else if (c === '2N') shows(s, 20, 22, 'balanced')
      else if (c === '2C') points(s, 22, 37)
      else if (level === 1) shows(s, 10, 21, strain, 'HS'.includes(strain) ? 5 : 3)
      else if (level === 2) shows(s, 5, 11, strain, 6)
      else if (strain !== 'N') shows(s, 5, 11, strain, 7)
      return
    }

    // After 1NT/2NT/2♣ the partnership's bids are mostly conventional – read only 3NT over 1NT.
    if (/^(1N|2N|2C)$/.test(opening) && (s === opener || partner(s) === opener)) {
      if (c === '3N' && opening === '1N' && s !== opener && !mine.length) points(s, 10, 15)
      return
    }

    if (s === opener) {
      // Opener's rebid: partner's suit shows support, the same suit again six, a new suit four.
      if (strain !== 'N') length(s, strain, partnerHas ? 3 : mine.some((b) => b[1] === strain) ? 6 : 4)
      return
    }

    if (partner(s) === opener) {
      // Responder. Over 1♥/1♠ undisturbed: Bergen (3♣/3♦) and splinters show four trumps, not the suit bid.
      if (/^1[HS]$/.test(opening) && !mine.length && calls[i - 1] === 'P' && strain !== opening[1] && (c === '3C' || c === '3D' || c === '3S' || (level === 4 && c !== '4S'))) {
        length(s, opening[1], 4)
        if (c !== '3C' && c !== '3D') lim(s).max[SUIT.indexOf(strain)] = 1
        return
      }
      if (strain === 'N') {
        if (c === '1N' && !mine.length) points(s, 5, 11)
      } else if (partnerHas) length(s, strain, 'HS'.includes(strain) ? 3 : 4)
      else if (!mine.length) shows(s, level === 1 ? 5 : 9, 37, strain, 4)
      else length(s, strain, 4)
      return
    }

    // The opponents of the opener.
    const partnerBids = bidBy(partner(s))
    if (!mine.length && !partnerBids.length) {
      // Multi-Landy over 1NT: 2♣ both majors, 2♦ one long major, 2♥/2♠ five.
      if (opening === '1N' && (c === '2C' || c === '2D')) {
        if (c === '2C') (length(s, 'S', 4), length(s, 'H', 4))
        return
      }
      if (c === '1N') shows(s, 15, 18, 'balanced')
      else if (strain !== 'N') shows(s, level >= 3 ? 5 : 7, 17, strain, level >= 3 ? 6 : 5)
    } else if (strain !== 'N') length(s, strain, partnerHas ? 3 : 4)
  })
  return out
}

const nextOf = (s: Seat): Seat => SEATS[(SEATS.indexOf(s) + 1) % 4]
