/**
 * A bot that plays single-dummy, like a strong player: it sees only what that seat would see at the
 * table (its own hand, dummy once faced, the cards played). For each card it deals the unseen cards
 * many times – fitting the voids shown, the auction and what the cards played say (leads.ts, signals.ts,
 * plays.ts) – solves every deal double-dummy and plays the card that reaches its side's goal (make /
 * beat the contract) on the most deals. As a defender it leads by the conventions (leads.ts) and signals (signals.ts) with
 * cards that cost (almost) nothing.
 */
import { auctionLimits, fitsLimits, type HandLimits } from './auction'
import { SEATS, nextSeat, type Board, type Seat } from './board'
import { cardTricks, ddRequest } from './dd'
import { RANK_ORDER, legalCards, type PlayState } from './play'
import { conventionalLead, isNewSuitLead, readLeads } from './leads'
import { readPlays } from './plays'
import { readSignals, signalCard, type Clue } from './signals'

/** Deals made for each one kept, when the cards played say which are likely. */
const POOL = 12

const partner = (s: Seat) => nextSeat(nextSeat(s))
const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2

/** Whose eyes a seat plays with: dummy's cards are chosen by declarer. */
export const playerOf = (s: Seat, declarer: Seat) => (s === partner(declarer) ? declarer : s)

/** Dummy goes face up once the opening lead is made. */
export const dummyShown = (st: PlayState) => st.tricks.length > 0 || st.current.length > 0

/** Seats whose cards this player sees: their own and dummy (once faced; declarer always sees it). */
export function seenBy(player: Seat, declarer: Seat, st: PlayState): Seat[] {
  const dummy = partner(declarer)
  if (player === declarer) return [declarer, dummy]
  return dummyShown(st) && player !== dummy ? [player, dummy] : [player]
}

/** Suits each seat showed out of. */
function voidsOf(st: PlayState): Record<Seat, Set<string>> {
  const v = { N: new Set<string>(), E: new Set<string>(), S: new Set<string>(), W: new Set<string>() }
  for (const t of [...st.tricks.map((t) => t.cards), st.current]) {
    const led = t[0]?.card[0]
    for (const p of t.slice(1)) if (p.card[0] !== led) v[p.seat].add(led)
  }
  return v
}

/** Cards each seat has played so far. */
function playedBy(st: PlayState): Record<Seat, string[]> {
  const out: Record<Seat, string[]> = { N: [], E: [], S: [], W: [] }
  for (const p of [...st.tricks.flatMap((t) => t.cards), ...st.current]) out[p.seat].push(p.card)
  return out
}

const asHand = (cards: string[]) => [...'SHDC'].map((s) => cards.filter((c) => c[0] === s).map((c) => c[1]).join(''))

/**
 * Deals of the cards this player can't see, each a full `left` (cards still held by every seat).
 * Every deal keeps each hidden seat's card count and voids. Many deals that fit the auction are made,
 * and n of them drawn by how likely the cards played so far make them (clues); only when too few fit
 * the auction, the rest are any deals.
 */
export function sampleDeals(
  st: PlayState,
  player: Seat,
  declarer: Seat,
  limits: Partial<Record<Seat, HandLimits>>,
  n: number,
  rnd: () => number = Math.random,
  budget = 4000,
  clues: Clue[] = [],
): Record<Seat, string[]>[] {
  const seen = new Set(seenBy(player, declarer, st))
  const hidden = SEATS.filter((s) => !seen.has(s) && st.left[s].length)
  const pool = hidden.flatMap((s) => st.left[s])
  if (hidden.length <= 1) return [st.left]

  const voids = voidsOf(st)
  const played = playedBy(st)
  // Most constrained seat first.
  const order = [...hidden].sort((a, z) => voids[z].size - voids[a].size)
  const fits: Record<Seat, string[]>[] = []
  const loose: Record<Seat, string[]>[] = []
  const myClues = clues.filter((c) => hidden.includes(c.seat))
  const wanted = myClues.length ? n * POOL : n

  for (let attempt = 0; attempt < budget && fits.length < wanted; attempt++) {
    const rest = [...pool]
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[rest[i], rest[j]] = [rest[j], rest[i]]
    }
    const left = { ...st.left }
    let ok = true
    for (const s of order) {
      const want = st.left[s].length
      const own: string[] = []
      for (let i = 0; i < rest.length && own.length < want;)
        if (voids[s].has(rest[i][0])) i++
        else own.push(rest.splice(i, 1)[0])
      if (own.length < want) {
        ok = false
        break
      }
      left[s] = own
    }
    if (!ok) continue
    const fitsAuction = hidden.every((s) => !limits[s] || fitsLimits(asHand([...left[s], ...played[s]]), limits[s]!))
    if (fitsAuction) fits.push(left)
    else if (loose.length < n) loose.push(left)
  }
  // Draw n without repeats, each deal with a chance in proportion to its likelihood.
  const likely = (left: Record<Seat, string[]>) =>
    myClues.reduce((w, c) => (c.ok([...left[c.seat], ...played[c.seat]]) ? w : w * c.unless), 1)
  const drawn =
    fits.length > n
      ? fits
          .map((left) => ({ left, key: Math.log(rnd()) / likely(left) }))
          .sort((a, b) => b.key - a.key)
          .map((x) => x.left)
      : fits
  const out = [...drawn, ...loose].slice(0, n)
  // The voids can't all be kept (shouldn't happen): play with the real cards rather than nothing.
  return out.length ? out : [st.left]
}

/**
 * The best cards, given what each legal card took on every sampled deal (tricks for the side to
 * move, from the current trick on): first most deals that reach the side's goal, then most tricks.
 * With a trickWeight, a trick counts as that part of a deal at the goal. Equal cards lowest first.
 */
export function bestCards(results: Record<string, number>[], legal: string[], need: number, trickWeight = 0): string[] {
  const scored = legal.map((c) => ({ c, ...scoreCard(results, c, need) }))
  const worth = (x: { goal: number; tricks: number }) => x.goal + trickWeight * x.tricks
  const best = scored.reduce((a, b) => ((worth(b) - worth(a) || b.goal - a.goal || b.tricks - a.tricks) > 0 ? b : a))
  const ties = scored.filter((x) => x.goal === best.goal && x.tricks === best.tricks).map((x) => x.c)
  return ties.sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))
}

/** On how many deals a card reaches the goal, and its tricks over all deals. */
export function scoreCard(results: Record<string, number>[], c: string, need: number) {
  let goal = 0
  let tricks = 0
  for (const r of results) {
    const t = r[c] ?? 0
    tricks += t
    if (t >= need) goal++
  }
  return { goal, tricks }
}

/**
 * The conventional card may replace the best one when it's nearly as good: partner reads it, and
 * experts accept a tiny double-dummy cost for that. Up to 1 deal in 20 less at the goal and a tenth of
 * a trick on average.
 */
export function closeEnough(results: Record<string, number>[], card: string, best: string, need: number) {
  const a = scoreCard(results, card, need)
  const b = scoreCard(results, best, need)
  const n = results.length
  return a.goal >= b.goal - Math.max(1, Math.round(n / 20)) && a.tricks >= b.tricks - n / 10
}

/**
 * The best card and some card that differs from it are too close to tell apart on these deals: within
 * a fifth of the deals at the goal (about what chance alone moves on 40 deals).
 */
export function tooClose(results: Record<string, number>[], legal: string[], need: number, trickWeight = 0) {
  const best = chooseCard(results, legal, need, trickWeight)
  const top = scoreCard(results, best, need).goal
  const margin = Math.max(2, results.length / 5)
  return legal.some((c) => results.some((r) => r[c] !== r[best]) && top - scoreCard(results, c, need).goal <= margin)
}

/**
 * A defender second to the trick, about to play an honour (A–J) of the suit led: the lowest card of
 * the suit instead, when it is nearly as good. Null = play the best card.
 */
export function secondHandLow(
  st: PlayState,
  declarer: Seat,
  legal: string[],
  results: Record<string, number>[],
  best: string,
  need: number,
): string | null {
  if (sameSide(st.turn, declarer) || st.current.length !== 1) return null
  const led = st.current[0].card[0]
  if (best[0] !== led || RANK_ORDER(best) > 3) return null
  const low = legal.filter((c) => c[0] === led).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
  if (low === best || RANK_ORDER(low) <= 3) return null
  // The solver's declarer always finds the line a duck asks for, so the solver undervalues ducking:
  // allow up to 1 deal in 10 less at the goal and a quarter trick on average.
  const a = scoreCard(results, low, need)
  const b = scoreCard(results, best, need)
  const n = results.length
  return a.goal >= b.goal - Math.max(1, Math.round(n / 10)) && a.tricks >= b.tricks - n / 4 ? low : null
}

/** The card to play: the lowest of the best. */
export const chooseCard = (results: Record<string, number>[], legal: string[], need: number, trickWeight = 0) =>
  bestCards(results, legal, need, trickWeight)[0]

/**
 * What a trick is worth to a defender, in deals at the goal: a tiny edge at the goal is often chance, a
 * clear edge in tricks isn't. (Measured on 1600 deals: fewer tricks lost, as many contracts beaten. For
 * declarer it cost contracts, so declarer counts tricks only between equals.)
 */
const DEFENCE_TRICK = 0.1

/**
 * A lead from a sequence: the top of the touching cards above this one (cards already played count
 * as touching), when every deal says they're worth the same.
 */
export function topOfSequence(card: string, hand: string[], gone: Set<string>, same: (c: string) => boolean) {
  let top = card
  for (let r = RANK_ORDER(card) - 1; r >= 0; r--) {
    const c = card[0] + 'AKQJT98765432'[r]
    if (gone.has(c)) continue
    if (!hand.includes(c) || !same(c)) break
    top = c
  }
  return top
}

/**
 * How many deals to sample: more deals = sounder choices. Fewer early in the play, where each solve
 * is slowest (about 0.1 s), so a card takes a second or two.
 */
const samplesFor = (st: PlayState) => (st.tricks.length < 3 ? 40 : st.tricks.length < 7 ? 56 : 80)

/** The bot's card for the seat to move. `shown` = what the auction said, when the caller knows it better. */
export async function botCard(st: PlayState, contract: string, declarer: Seat, board: Board, shown?: Partial<Record<Seat, HandLimits>>): Promise<string> {
  const legal = legalCards(st)
  if (legal.length === 1) return legal[0]
  const player = playerOf(st.turn, declarer)
  const limits = shown ?? (board.dealer && board.auction.length ? auctionLimits(board.dealer, board.auction) : {})
  const clues = [...readSignals(st, declarer, contract, player), ...readLeads(st, declarer, contract, player), ...readPlays(st, declarer, contract, player)]

  // The side to move's goal, counted from the current trick on.
  const level = Number(contract[0])
  const remaining = 13 - st.tricks.length
  const declarerNeeds = level + 6 - st.declarerTricks
  const need = sameSide(st.turn, declarer) ? declarerNeeds : remaining - declarerNeeds + 1

  const trickWeight = sameSide(st.turn, declarer) ? 0 : DEFENCE_TRICK

  // A close choice is decided by which deals came up: deal more (up to 3 rounds) before choosing.
  const results: Record<string, number>[] = []
  for (let round = 0; round < 3; round++) {
    const deals = sampleDeals(st, player, declarer, limits, samplesFor(st), Math.random, 4000, clues)
    results.push(...(await Promise.all(deals.map((left) => cardTricks(ddRequest(st, left, contract), legal)))))
    if (deals.length <= 1 || !tooClose(results, legal, need, trickWeight)) break
  }

  const ties = bestCards(results, legal, need, trickWeight)
  const card = ties[0]
  // Second hand low: a defender second to the trick keeps the honour when a low card is nearly as good
  // (it holds up an ace, and makes declarer guess – the solver always guesses right).
  const low = secondHandLow(st, declarer, legal, results, card, need)
  if (low) {
    const same = legal.filter((c) => results.every((r) => r[c] === r[low])).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))
    return signalCard(st, declarer, contract, st.left[st.turn], same) ?? low
  }
  if (st.current.length) return signalCard(st, declarer, contract, st.left[st.turn], ties) ?? card
  // A defender leading a new suit: the conventional card of the suit chosen, if it costs (almost) nothing.
  if (!sameSide(st.turn, declarer) && isNewSuitLead(st, declarer, card[0])) {
    const conv = conventionalLead(st.left[st.turn].filter((c) => c[0] === card[0]), contract[1] === 'N', st.tricks.length > 0)
    if (closeEnough(results, conv, card, need)) return conv
  }
  const gone = new Set([...st.tricks.flatMap((t) => t.cards.map((p) => p.card))])
  return topOfSequence(card, legal, gone, (c) => results.every((r) => r[c] === r[card]))
}
