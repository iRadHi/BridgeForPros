/**
 * Playing a board: complete the deal, replay the cards played so far, legal cards, trick winner
 * and the duplicate score of the result.
 *
 * A card is suit letter + rank: 'SA', 'HT', 'C2'. Hands use the Board format: 4 holdings ♠♥♦♣.
 */
import { RANKS, SEATS, boardProblems, nextSeat, type Board, type Seat, type Vul } from './board'

export const SUIT_LETTERS = 'SHDC'
export type Hands = Record<Seat, string[]>

export interface Deal {
  hands: Hands
  /** Seats the question didn't show, dealt at random from the cards left over. */
  random: Seat[]
}

/** The question's hands plus the missing ones dealt at random. null = the shown hands aren't valid. */
export function completeDeal(b: Board, rnd: () => number = Math.random): Deal | null {
  if (!Object.keys(b.hands).length || boardProblems(b).length) return null
  const random = SEATS.filter((s) => !b.hands[s])
  const used = new Set(SEATS.flatMap((s) => cardsOf(b.hands[s] ?? [])))
  const rest = [...SUIT_LETTERS].flatMap((s) => [...RANKS].map((r) => s + r)).filter((c) => !used.has(c))
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  const hands = {} as Hands
  for (const s of SEATS) hands[s] = b.hands[s] ?? toHand(rest.splice(0, 13))
  return { hands, random }
}

export const cardsOf = (hand: string[]) => hand.flatMap((h, i) => [...h].map((r) => SUIT_LETTERS[i] + r))

const rankOrder = (c: string) => RANKS.indexOf(c[1])

function toHand(cards: string[]) {
  return [...SUIT_LETTERS].map((s) =>
    cards
      .filter((c) => c[0] === s)
      .sort((a, b) => rankOrder(a) - rankOrder(b))
      .map((c) => c[1])
      .join(''),
  )
}

export interface PlayedCard {
  seat: Seat
  card: string
}

export interface PlayState {
  /** Finished tricks, each with its winner. */
  tricks: { cards: PlayedCard[]; winner: Seat }[]
  /** The trick being played (0–3 cards). */
  current: PlayedCard[]
  /** Whose turn it is. */
  turn: Seat
  /** Cards still in each hand. */
  left: Record<Seat, string[]>
  /** Tricks won by the declarer's side. */
  declarerTricks: number
  done: boolean
}

/** Trump suit letter of a contract ('4S' → 'S', '3N' → null). */
export const trumpOf = (contract: string) => (contract[1] === 'N' ? null : contract[1])

export function trickWinner(trick: PlayedCard[], trump: string | null): Seat {
  let best = trick[0]
  for (const p of trick.slice(1)) {
    const beats = p.card[0] === best.card[0] ? rankOrder(p.card) < rankOrder(best.card) : p.card[0] === trump
    if (beats) best = p
  }
  return best.seat
}

const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2

/** The state after these cards were played, starting with the opening lead (left of declarer). */
export function replay(deal: Deal, contract: string, declarer: Seat, played: string[]): PlayState {
  const trump = trumpOf(contract)
  const left = {} as Record<Seat, string[]>
  for (const s of SEATS) left[s] = cardsOf(deal.hands[s])
  const st: PlayState = {
    tricks: [],
    current: [],
    turn: nextSeat(declarer),
    left,
    declarerTricks: 0,
    done: false,
  }
  for (const card of played) {
    st.left[st.turn] = st.left[st.turn].filter((c) => c !== card)
    st.current.push({ seat: st.turn, card })
    if (st.current.length === 4) {
      const winner = trickWinner(st.current, trump)
      st.tricks.push({ cards: st.current, winner })
      if (sameSide(winner, declarer)) st.declarerTricks++
      st.current = []
      st.turn = winner
    } else st.turn = nextSeat(st.turn)
  }
  st.done = st.tricks.length === 13
  return st
}

/** Cards the player to move may play: follow the suit led if able. */
export function legalCards(st: PlayState): string[] {
  const hand = st.left[st.turn]
  if (!st.current.length) return hand
  const led = st.current[0].card[0]
  const follow = hand.filter((c) => c[0] === led)
  return follow.length ? follow : hand
}

const isVul = (vul: Vul | null, declarer: Seat) =>
  vul === 'all' ||
  (vul === 'ns' && (declarer === 'N' || declarer === 'S')) ||
  (vul === 'ew' && (declarer === 'E' || declarer === 'W'))

/**
 * Duplicate score for the declarer's side. tricks = tricks the declarer's side took.
 * Returns the over/under tricks too (+1 = one overtrick, -2 = down two).
 */
export function scoreResult(contract: string, declarer: Seat, vul: Vul | null, tricks: number) {
  const level = Number(contract[0])
  const strain = contract[1]
  const dbl = contract.endsWith('XX') ? 2 : contract.endsWith('X') ? 1 : 0
  const v = isVul(vul, declarer)
  const diff = tricks - (level + 6)

  if (diff < 0) {
    const down = -diff
    let pen = 0
    for (let i = 1; i <= down; i++) {
      if (!dbl) pen += v ? 100 : 50
      else if (i === 1) pen += v ? 200 : 100
      else if (i <= 3 && !v) pen += 200
      else pen += 300
    }
    return { diff, score: -pen * (dbl === 2 ? 2 : 1) }
  }

  const per = strain === 'C' || strain === 'D' ? 20 : 30
  const mult = 2 ** dbl
  const trickPts = (per * level + (strain === 'N' ? 10 : 0)) * mult
  let score = trickPts
  score += trickPts >= 100 ? (v ? 500 : 300) : 50
  if (level === 6) score += v ? 750 : 500
  if (level === 7) score += v ? 1500 : 1000
  score += dbl * 50
  score += diff * (dbl ? (v ? 200 : 100) * dbl : per)
  return { diff, score }
}
