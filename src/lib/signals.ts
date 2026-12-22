/**
 * Defensive signals, as the group plays them:
 * - Partner leads a suit: attitude – a high spot encourages, a low one discourages.
 * - Declarer's side leads a suit: count – high-low with an even number, low with an odd one.
 * - First discard, Italian: an odd spot encourages the suit thrown; an even spot discourages it and
 *   asks (Lavinthal) for one of the other two suits – a high even for the higher, a low even for the lower.
 * Only the first card a defender plays in a suit (and the first discard) is a signal.
 *
 * The bot gives these signals – only among cards worth the same, so a signal never costs a trick – and
 * reads them: deals that contradict a signal are sampled less often (Clue.unless, measured on real play).
 */
import { SEATS, nextSeat, type Seat } from './board'
import { RANK_ORDER, trickWinner, trumpOf, type PlayState, type PlayedCard } from './play'

const SUITS = 'SHDC'
const partner = (s: Seat) => nextSeat(nextSeat(s))
const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2
const isSpot = (c: string) => '98765432'.includes(c[1])
const spotValue = (c: string) => Number(c[1])
const has = (hand: string[], suit: string, ranks: string) => hand.some((c) => c[0] === suit && ranks.includes(c[1]))

/** A spot that reads high or low; 6 and honors say nothing. */
const reads = (c: string): 'high' | 'low' | null =>
  !isSpot(c) ? null : spotValue(c) >= 7 ? 'high' : spotValue(c) <= 5 ? 'low' : null

/** What a defender wants partner to see in a suit: an honor, or (at a trump contract) a doubleton to ruff. */
const likes = (hand: string[], suit: string, trump: string | null, honorLed: boolean) =>
  has(hand, suit, honorLed ? 'AKQJ' : 'AKQ') ||
  (!!trump && suit !== trump && hand.filter((c) => c[0] === suit).length === 2)

/** The two suits a Lavinthal discard chooses between (higher first), or null when there aren't two. */
function lavinthal(led: string, thrown: string, trump: string | null): [string, string] | null {
  const other = [...SUITS].filter((s) => s !== led && s !== thrown && s !== trump)
  return other.length === 2 ? [other[0], other[1]] : null
}

/** Every card played so far, each with the trick it belongs to (in order). */
const history = (st: PlayState) => [...st.tricks.map((t) => t.cards), ...(st.current.length ? [st.current] : [])]

/** Did this seat already play a card of this suit / discard, before this trick? */
const playedSuitBefore = (tricks: PlayedCard[][], upTo: number, seat: Seat, suit: string) =>
  tricks.slice(0, upTo).some((t) => t.some((p) => p.seat === seat && p.card[0] === suit))
const discardedBefore = (tricks: PlayedCard[][], upTo: number, seat: Seat, trump: string | null) =>
  tricks.slice(0, upTo).some((t) => t.some((p) => p.seat === seat && p.card[0] !== t[0].card[0] && p.card[0] !== trump))

/**
 * The signal the bot gives as a defender, chosen among `ties` (cards worth the same on every deal).
 * hand = the cards it holds now. null = no signal here: play as usual.
 */
export function signalCard(st: PlayState, declarer: Seat, contract: string, hand: string[], ties: string[]): string | null {
  const seat = st.turn
  if (sameSide(seat, declarer) || !st.current.length || ties.length < 2) return null
  const trump = trumpOf(contract)
  const tricks = history(st)
  const now = tricks.length - 1
  const lead = st.current[0]
  const led = lead.card[0]
  const spots = (suit: string) => ties.filter((c) => c[0] === suit && isSpot(c))
  const high = (cs: string[]) => [...cs].sort((a, z) => RANK_ORDER(a) - RANK_ORDER(z))[0]
  const low = (cs: string[]) => [...cs].sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]

  if (hand.some((c) => c[0] === led)) {
    if (playedSuitBefore(tricks, now, seat, led)) return null
    const cs = spots(led)
    if (cs.length < 2) return null
    if (lead.seat === partner(seat)) return likes(hand, led, trump, !isSpot(lead.card)) ? high(cs) : low(cs)
    // Count: the length now is the length dealt (first card in the suit).
    const n = hand.filter((c) => c[0] === led).length
    return n % 2 === 0 ? high(cs) : low(cs)
  }

  // A discard (not a ruff).
  if (discardedBefore(tricks, now, seat, trump)) return null
  const throws = ties.filter((c) => c[0] !== trump && isSpot(c))
  if (!throws.length) return null
  const strength = (s: string) =>
    hand.filter((c) => c[0] === s).reduce((n, c) => n + ({ A: 4, K: 3, Q: 2, J: 1 }[c[1]] ?? 0), 0)
  const wanted = [...SUITS]
    .filter((s) => s !== trump && s !== led && strength(s) >= 3)
    .sort((a, z) => strength(z) - strength(a))[0]
  if (!wanted) return null
  // An odd card in the suit wanted…
  const odd = throws.filter((c) => c[0] === wanted && spotValue(c) % 2 === 1)
  if (odd.length) return high(odd)
  // …else an even card elsewhere pointing to it.
  for (const c of throws.filter((c) => c[0] !== wanted && spotValue(c) % 2 === 0 && !has(hand, c[0], 'AK'))) {
    const pair = lavinthal(led, c[0], trump)
    if (!pair) continue
    const evens = throws.filter((x) => x[0] === c[0] && spotValue(x) % 2 === 0)
    if (pair[0] === wanted) return high(evens)
    if (pair[1] === wanted) return low(evens)
  }
  return null
}

/** Something a signal says about a seat's hand as dealt (all 13 cards). */
export interface Clue {
  seat: Seat
  ok: (dealt: string[]) => boolean
  /** How likely the card played still is when ok doesn't hold (1 = says nothing, 0 = impossible). */
  unless: number
}

/** What the defenders' signals so far say, as read by `reader` (never its own cards). */
export function readSignals(st: PlayState, declarer: Seat, contract: string, reader: Seat): Clue[] {
  const trump = trumpOf(contract)
  const tricks = history(st)
  const clues: Clue[] = []
  tricks.forEach((t, ti) => {
    const led = t[0].card[0]
    t.forEach((p, i) => {
      if (i === 0 || p.seat === reader || sameSide(p.seat, declarer)) return
      const seat = p.seat
      const suit = p.card[0]
      if (suit === led) {
        if (playedSuitBefore(tricks, ti, seat, led)) return
        const r = reads(p.card)
        if (!r) return
        if (t[0].seat === partner(seat)) {
          // Attitude – unless the card was played to win the trick.
          if (trickWinner(t.slice(0, i + 1), trump) === seat) return
          const honorLed = !isSpot(t[0].card)
          clues.push({
            seat,
            unless: r === 'high' ? 0.5 : 0.85,
            ok: r === 'high' ? (h) => likes(h, led, trump, honorLed) : (h) => !has(h, led, 'AK'),
          })
        } else if (sameSide(t[0].seat, declarer)) {
          const even = r === 'high'
          clues.push({ seat, unless: 0.75, ok: (h) => (h.filter((c) => c[0] === led).length % 2 === 0) === even })
        }
      } else if (suit !== trump && isSpot(p.card) && !discardedBefore(tricks, ti, seat, trump)) {
        if (spotValue(p.card) % 2 === 1) clues.push({ seat, unless: 0.85, ok: (h) => has(h, suit, 'AKQ') })
        else {
          clues.push({ seat, unless: 0.75, ok: (h) => !has(h, suit, 'AK') })
          const pair = lavinthal(led, suit, trump)
          if (pair) {
            const want = spotValue(p.card) >= 6 ? pair[0] : pair[1]
            clues.push({ seat, unless: 0.9, ok: (h) => has(h, want, 'AKQ') })
          }
        }
      }
    })
  })
  return clues
}
