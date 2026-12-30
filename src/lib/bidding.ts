/** The auction: whose turn it is, which calls are legal, when it ends – and scoring against the field. */
import { SEATS, contractFromAuction, type Seat } from './board'

const STRAINS = 'CDHSN'
export const isBid = (c: string) => /^[1-7][CDHSN]$/.test(c)
/** 0 = 1♣ … 34 = 7NT. */
export const bidRank = (c: string) => (Number(c[0]) - 1) * 5 + STRAINS.indexOf(c[1])
export const seatOfCall = (dealer: Seat, i: number) => SEATS[(SEATS.indexOf(dealer) + i) % 4]

export const lastBid = (calls: string[]) => [...calls].reverse().find(isBid) ?? null

/** Over after three passes following a bid, or four passes from the start. */
export const auctionOver = (calls: string[]) =>
  calls.length >= 4 && calls.slice(-3).every((c) => c === 'P') && (calls.length > 4 || calls[0] === 'P' || isBid(calls[0]))

export function isLegalCall(calls: string[], c: string): boolean {
  if (auctionOver(calls)) return false
  if (c === 'P') return true
  if (isBid(c)) {
    const last = lastBid(calls)
    return !last || bidRank(c) > bidRank(last)
  }
  // Double / redouble: the last call that isn't a pass must be the other side's bid / double.
  const back = [...calls].reverse().findIndex((x) => x !== 'P')
  if (back < 0 || back % 2 === 1) return false
  const x = calls[calls.length - 1 - back]
  return c === 'X' ? isBid(x) : c === 'XX' ? x === 'X' : false
}

/** null while bidding goes on, or when everyone passed (contract ''). */
export function auctionResult(dealer: Seat, calls: string[]): { contract: string; declarer: Seat | null } | null {
  if (!auctionOver(calls)) return null
  return contractFromAuction(dealer, calls) ?? { contract: '', declarer: null }
}

// ---- scoring against the field ----

/** One result of the field: contract ('P' = passed out), declarer, tricks, N-S score, how many tables. */
export type FieldRow = [contract: string, declarer: string, tricks: number, score: number, times: number]

const IMP_STEPS = [20, 50, 90, 130, 170, 220, 270, 320, 370, 430, 500, 600, 750, 900, 1100, 1300, 1500, 1750, 2000, 2250, 2500, 3000, 3500, 4000] // prettier-ignore
/** IMPs for a difference in score. */
export function imps(diff: number): number {
  const n = IMP_STEPS.filter((s) => Math.abs(diff) >= s).length
  return diff < 0 ? -n : n
}

/** N-S against every table of the field: average IMPs, and matchpoints in percent (ties = half). */
export function versusField(score: number, field: FieldRow[]): { imps: number; mp: number; tables: number } {
  let n = 0
  let i = 0
  let p = 0
  for (const [, , , s, times] of field) {
    n += times
    i += imps(score - s) * times
    p += (score > s ? 1 : score === s ? 0.5 : 0) * times
  }
  return n ? { imps: i / n, mp: (100 * p) / n, tables: n } : { imps: 0, mp: 50, tables: 0 }
}
