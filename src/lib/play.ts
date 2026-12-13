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
  /** Seats the question didn't show, taken from the solution's diagram. */
  fromSolution: Seat[]
  /** The solution's hands were placed on the hidden seats by where they sit in its diagram – a guess to check. */
  byPlace?: boolean
}

/** Where a seat sits in a diagram: row (top to bottom), then column (left to right). */
const PLACE: Record<Seat, [number, number]> = { N: [0, 1], W: [1, 0], E: [1, 2], S: [2, 1] }
const byPlace = (a: Seat, b: Seat) => PLACE[a][0] - PLACE[b][0] || PLACE[a][1] - PLACE[b][1]

/**
 * The question's hands plus the missing ones: from the solution's diagram when it agrees with every
 * hand the question shows, else at random (cards the question says a hidden seat already played go
 * to that seat). null = the question's hands aren't valid.
 */
export function completeDeal(b: Board, solution?: Board['hands'] | null, rnd: () => number = Math.random): Deal | null {
  // No hand read from the question: only a full deal from the solution can help.
  const noHands = !Object.keys(b.hands).length
  if (!noHands && boardProblems(b).length) return null
  const missing = SEATS.filter((s) => !b.hands[s])

  if (solution && missing.length) {
    const valid = (h: Board['hands']) => SEATS.every((s) => h[s]) && !boardProblems({ ...b, hands: h }).length
    const agrees = SEATS.every((s) => !b.hands[s] || !solution[s] || b.hands[s]!.join() === solution[s]!.join())
    if (agrees) {
      const merged: Board['hands'] = { ...solution, ...b.hands }
      const absent = SEATS.filter((s) => !merged[s])
      // Three hands known: the fourth is the cards left over.
      if (absent.length === 1) merged[absent[0]] = toHand(leftOver(merged))
      if (valid(merged)) return { hands: merged as Hands, random: [], fromSolution: missing }
    }
    // Often the solution shows just the hidden hands, without a compass, so they were labelled by
    // place (top = North…) and collide with the question's seats. Same count, no shared cards:
    // put them on the hidden seats in the same order of place.
    const sol = SEATS.filter((s) => solution[s]).sort(byPlace)
    const shown = new Set(cardsOf(SEATS.flatMap((s) => b.hands[s] ?? [])))
    if (sol.length === missing.length && sol.every((s) => cardsOf(solution[s]!).every((c) => !shown.has(c)))) {
      const merged: Board['hands'] = { ...b.hands }
      ;[...missing].sort(byPlace).forEach((s, i) => (merged[s] = solution[sol[i]]))
      if (valid(merged)) return { hands: merged as Hands, random: [], fromSolution: missing, byPlace: true }
    }
  }

  if (noHands) return null

  const forced: Partial<Record<Seat, string[]>> = {}
  if (b.played?.length && b.contract && b.declarer) {
    const seats = seatsOfPlay(b.contract, b.declarer, b.played)
    b.played.forEach((c, i) => {
      if (!b.hands[seats[i]]) (forced[seats[i]] ??= []).push(c)
    })
  }
  const taken = new Set(Object.values(forced).flat())
  const rest = leftOver(b.hands).filter((c) => !taken.has(c))
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  const hands = {} as Hands
  for (const s of SEATS) {
    const own = forced[s] ?? []
    hands[s] = b.hands[s] ?? toHand([...own, ...rest.splice(0, Math.max(0, 13 - own.length))])
  }
  return { hands, random: missing, fromSolution: [] }
}

/** Cards not in any of these hands. */
const leftOver = (hands: Board['hands']) => {
  const used = new Set(SEATS.flatMap((s) => cardsOf(hands[s] ?? [])))
  return [...SUIT_LETTERS].flatMap((s) => [...RANKS].map((r) => s + r)).filter((c) => !used.has(c))
}

/** Who played each card of a sequence: the lead is left of declarer, each trick's winner leads the next. */
export function seatsOfPlay(contract: string, declarer: Seat, played: string[]): Seat[] {
  const trump = trumpOf(contract)
  const out: Seat[] = []
  let turn = nextSeat(declarer)
  let trick: PlayedCard[] = []
  for (const card of played) {
    out.push(turn)
    trick.push({ seat: turn, card })
    if (trick.length === 4) {
      turn = trickWinner(trick, trump)
      trick = []
    } else turn = nextSeat(turn)
  }
  return out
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

/** The longest start of this card sequence that can be played legally with this deal. */
export function playablePrefix(deal: Deal, contract: string, declarer: Seat, cards: string[]): string[] {
  const ok: string[] = []
  for (const c of cards) {
    const st = replay(deal, contract, declarer, ok)
    if (st.done || !legalCards(st).includes(c)) break
    ok.push(c)
  }
  return ok
}

/** Where play starts: the position the question describes, else after the given opening lead. */
export const startOf = (b: Board, deal: Deal, contract: string, declarer: Seat) =>
  playablePrefix(deal, contract, declarer, b.played?.length ? b.played : b.lead ? [b.lead] : [])
