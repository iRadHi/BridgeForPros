/**
 * Lead conventions, as the group plays them, for a defender leading a suit the defence hasn't led yet:
 * - a singleton; the top of a doubleton;
 * - the top of touching honors (AK, KQ, QJ, JT, T9) – but against NT, from four or more cards, only with
 *   a third one next to them or a step away (AKJ, KQT, QJ9, JT8, T97); two alone (AKxx, JTxx) lead low;
 * - an interior sequence: the middle card (Q from AQJ, J from KJT / AJT, T from KT9 / QT9 / AT9);
 * - with an honor (A K Q J): the fourth best (from three cards: the lowest);
 * - without one: the second best, but the 9 from the top against NT;
 * - after the opening lead a new suit goes by attitude: the lowest from an honor, the highest without.
 *
 * The bot leads this way when it costs (almost) nothing, and reads the defenders' leads the same way:
 * deals where the lead fits the holding are sampled more often (so the rule of 11 and "a K lead shows the Q"
 * come by themselves).
 */
import { SEATS, type Seat } from './board'
import { RANK_ORDER, type PlayState } from './play'
import type { Clue } from './signals'

const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2
const touching = (a: string, b: string) => RANK_ORDER(b) - RANK_ORDER(a) === 1
const isHonor = (c: string, ranks = 'AKQJT') => ranks.includes(c[1])

/** The card the conventions lead from this holding (cards of one suit). */
export function conventionalLead(holding: string[], nt = false, later = false): string {
  const c = [...holding].sort((a, z) => RANK_ORDER(a) - RANK_ORDER(z))
  if (c.length <= 2) return c[0]
  const sequence = RANK_ORDER(c[2]) - RANK_ORDER(c[1]) <= 2
  const twoHonors = nt && c.length >= 4 && isHonor(c[0]) && !sequence
  if (isHonor(c[0]) && touching(c[0], c[1]) && !twoHonors) return c[0]
  if (isHonor(c[0]) && 'QJT'.includes(c[1][1]) && touching(c[1], c[2])) return c[1]
  const honor = c.some((x) => isHonor(x, 'AKQJ'))
  if (later) return honor ? c[c.length - 1] : c[0]
  if (honor) return c.length >= 4 ? c[3] : c[2]
  if (nt && c[0][1] === '9') return c[0]
  return c[1]
}

/** Each lead of a suit the defence hadn't led before: who led, the card and the trick it started. */
function newSuitLeads(st: PlayState, declarer: Seat) {
  const out: { seat: Seat; card: string; trick: number }[] = []
  const led = new Set<string>()
  const tricks = [...st.tricks.map((t) => t.cards), ...(st.current.length ? [st.current] : [])]
  tricks.forEach((t, i) => {
    const lead = t[0]
    if (sameSide(lead.seat, declarer)) return
    if (!led.has(lead.card[0])) out.push({ seat: lead.seat, card: lead.card, trick: i })
    led.add(lead.card[0])
  })
  return { out, tricks }
}

/** Does the defence lead this suit for the first time now? */
export const isNewSuitLead = (st: PlayState, declarer: Seat, suit: string) =>
  !st.tricks.some((t) => !sameSide(t.cards[0].seat, declarer) && t.cards[0].card[0] === suit)

/** What the defenders' leads say, as read by `reader` (never its own leads). */
export function readLeads(st: PlayState, declarer: Seat, contract: string, reader: Seat): Clue[] {
  const nt = contract[1] === 'N'
  const { out, tricks } = newSuitLeads(st, declarer)
  return out
    .filter((l) => l.seat !== reader)
    .map((l) => {
      const suit = l.card[0]
      // Cards of the suit the leader had already played (following to declarer) weren't held any more.
      const before = new Set(tricks.slice(0, l.trick).flatMap((t) => t.filter((p) => p.seat === l.seat).map((p) => p.card)))
      return {
        seat: l.seat,
        unless: 0.55,
        ok: (dealt: string[]) => conventionalLead(dealt.filter((c) => c[0] === suit && !before.has(c)), nt, l.trick > 0) === l.card,
      }
    })
}
