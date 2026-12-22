/**
 * What the cards the hidden hands played say about what they hold, by the way good players play:
 * - fourth to a trick the other side is winning: whoever could have beaten it, would have;
 * - winning a trick with a card, a defender doesn't hold the next lower card that would win it too;
 * - an honor thrown under a higher card was the last one of the suit; a small one, the smallest.
 *
 * `unless` was measured on 80 games from the book's problems: how often the inference failed for the
 * real hand, relative to deals that only fit the auction – kept a little careful, since people duck
 * and play false cards more than the bot does.
 */
import { SEATS, nextSeat, type Seat } from './board'
import { RANK_ORDER, trickWinner, trumpOf, type PlayState } from './play'
import type { Clue } from './signals'

const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2
const isHonor = (c: string) => 'AKQJT'.includes(c[1])

/** What the cards played so far say, as read by `reader` (never about its own hand or dummy). */
export function readPlays(st: PlayState, declarer: Seat, contract: string, reader: Seat): Clue[] {
  const trump = trumpOf(contract)
  const dummy = nextSeat(nextSeat(declarer))
  const clues: Clue[] = []
  const gone = new Set<string>()
  for (const t of [...st.tricks.map((t) => t.cards), st.current]) {
    t.forEach((p, i) => {
      const before = t.slice(0, i)
      gone.add(p.card)
      if (!i || p.seat === reader || p.seat === dummy || p.card[0] !== t[0].card[0]) return
      const out = new Set(gone)
      const suit = p.card[0]
      /** Didn't hold a card of the suit like this one when it played. */
      const none = (like: (c: string) => boolean, unless: number) =>
        clues.push({ seat: p.seat, unless, ok: (dealt) => !dealt.some((c) => c[0] === suit && !out.has(c) && like(c)) })

      const top = trickWinner(before, trump)
      const best = before.find((x) => x.seat === top)!.card
      const beats = (c: string) => best[0] === suit && RANK_ORDER(c) < RANK_ORDER(best)
      const lower = (c: string) => RANK_ORDER(c) > RANK_ORDER(p.card)
      const isDeclarer = sameSide(p.seat, declarer)
      if (beats(p.card)) {
        // Won with the lowest of equal cards.
        let next = RANK_ORDER(p.card) + 1
        while (next < 13 && out.has(suit + 'AKQJT98765432'[next])) next++
        const equal = suit + 'AKQJT98765432'[next]
        if (isHonor(p.card) && next < 13 && beats(equal)) none((c) => c === equal, isDeclarer ? 0.75 : 0.15)
        return
      }
      if (!sameSide(top, p.seat) && isHonor(best) && i === 3 && !isDeclarer) none(beats, 0.1)
      if (!sameSide(top, p.seat) && isHonor(best) && i === 2) none(beats, 0.5)
      if (isHonor(p.card)) none(lower, isDeclarer ? 0.35 : 0.2)
      else if (isDeclarer) none(lower, 0.3)
    })
  }
  return clues
}
