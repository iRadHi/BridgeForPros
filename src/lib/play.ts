/**
 * Playing a board: complete the deal, replay the cards played so far, legal cards, trick winner
 * and the duplicate score of the result.
 *
 * A card is suit letter + rank: 'SA', 'HT', 'C2'. Hands use the Board format: 4 holdings ♠♥♦♣.
 */
import { auctionLimits, fitsLimits } from './auction'
import { RANKS, SEATS, boardProblems, nextSeat, seatName, type Board, type Seat, type Vul } from './board'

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
  /** The auction limited the random hands: true = they fit it, false = no fitting deal was found. */
  fitsAuction?: boolean
}

/** Tries to deal random hands that fit the auction before giving up on it. */
const AUCTION_TRIES = 20000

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

  // Cards the question says hidden seats already played go to those seats. A masked one ('Sx': a
  // small spade) is the lowest spade not shown – never higher than the real one, so no trick changes
  // hands. A seat that showed out of a suit gets no more cards of it.
  // (No position given: the opening lead alone – its card belongs to the leader.)
  const given = b.played?.length ? b.played : b.lead ? [b.lead] : []
  const played = b.contract && b.declarer ? given : []
  const seats = played.length ? seatsOfPlay(b.contract, b.declarer!, played) : []
  let free = leftOver(b.hands).filter((c) => !played.includes(c))
  const forced: Partial<Record<Seat, string[]>> = {}
  const voids: Partial<Record<Seat, Set<string>>> = {}
  played.forEach((c, i) => {
    const s = seats[i]
    if (b.hands[s]) return
    let card = c
    if (c[1] === 'x') {
      card = free.filter((f) => f[0] === c[0]).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
      if (!card) return
      free = free.filter((f) => f !== card)
    }
    ;(forced[s] ??= []).push(card)
    const led = played[i - (i % 4)][0]
    if (c[0] !== led) (voids[s] ??= new Set()).add(led)
  })

  // A card only one hidden seat can still hold (the other showed out of the suit) is that seat's: dealt
  // at random, two seats out of a suit each would often leave one of them with cards it can't have.
  const sole = missing.map((s) => free.filter((c) => !voids[s]?.has(c[0]) && missing.every((t) => t === s || voids[t]?.has(c[0]))))
  if (missing.every((s, i) => (forced[s]?.length ?? 0) + sole[i].length <= 13)) {
    missing.forEach((s, i) => sole[i].length && (forced[s] ??= []).push(...sole[i]))
    free = free.filter((c) => !sole.some((x) => x.includes(c)))
  }

  // The hidden hands should fit the bidding (natural meanings): points and suit lengths.
  const fromAuction = b.dealer && b.auction.length ? auctionLimits(b.dealer, b.auction) : {}
  const limited = missing.filter((s) => fromAuction[s])
  const auctionTries = limited.length ? AUCTION_TRIES : 0

  for (let attempt = 0; ; attempt++) {
    const rest = [...free]
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[rest[i], rest[j]] = [rest[j], rest[i]]
    }
    // Most constrained seat first; after many failed tries give up on the auction, then on the voids.
    const strict = attempt < auctionTries + 50
    const order = [...missing].sort((a, z) => (voids[z]?.size ?? 0) - (voids[a]?.size ?? 0))
    const hands = {} as Hands
    let ok = true
    for (const s of order) {
      const own = [...(forced[s] ?? [])]
      for (let i = 0; i < rest.length && own.length < 13;)
        if (strict && voids[s]?.has(rest[i][0])) i++
        else own.push(rest.splice(i, 1)[0])
      if (own.length < 13) ok = false
      hands[s] = toHand(own)
    }
    if (!ok && strict) continue
    if (attempt < auctionTries && !limited.every((s) => fitsLimits(hands[s], fromAuction[s]!))) continue
    for (const s of SEATS) if (b.hands[s]) hands[s] = b.hands[s]!
    return {
      hands,
      random: missing,
      fromSolution: [],
      ...(limited.length ? { fitsAuction: attempt < auctionTries } : {}),
    }
  }
}

/**
 * The cards played as the public question shows them: a card of a hand the question hides becomes
 * 'Sx' (a small spade) – unless it's the lead, it's named in the question's text, or it won the
 * trick. The real cards stay with the solution, which players see only later.
 * told = more cards the text names, without their suit ("West plays the eight"): see maskHidden.
 */
export function maskPlayed(b: Board, played: string[], told: string[] = []): string[] {
  if (!b.contract || !b.declarer) return played
  const seats = seatsOfPlay(b.contract, b.declarer, played)
  const named = new Set([
    ...told,
    ...[...b.text.matchAll(/([♠♥♦♣])\s*(10|[AKQJ2-9])/g)].map(
      (m) => SUIT_LETTERS['♠♥♦♣'.indexOf(m[1])] + (m[2] === '10' ? 'T' : m[2]),
    ),
  ])
  // Named in words too: "the queen of spades", "the eight of clubs".
  const RANK_WORD: Record<string, string> = { ace: 'A', king: 'K', queen: 'Q', jack: 'J', knave: 'J', ten: 'T', nine: '9', eight: '8', seven: '7', six: '6', five: '5', four: '4', three: '3', two: '2' } // prettier-ignore
  for (const m of b.text.matchAll(/\b(ace|king|queen|jack|knave|ten|nine|eight|seven|six|five|four|three|two) of (spade|heart|diamond|club)s?\b/gi))
    named.add(m[2][0].toUpperCase() + RANK_WORD[m[1].toLowerCase()])
  if (b.lead) named.add(b.lead)
  const trump = trumpOf(b.contract)
  return played.map((c, i) => {
    if (b.hands[seats[i]] || named.has(c)) return c
    const first = i - (i % 4)
    const trick = played.slice(first, first + 4).map((card, j) => ({ seat: seats[first + j], card }))
    return trickWinner(trick, trump) === seats[i] ? c : c[0] + 'x'
  })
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

/** 0 = ace … 12 = two; a masked card ('Sx') counts as lower than any. */
export const RANK_ORDER = (c: string) => (c[1] === 'x' ? 13 : RANKS.indexOf(c[1]))
const rankOrder = RANK_ORDER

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

/**
 * The longest start of this card sequence that can be played legally with this deal.
 * A masked card ('Sx') is played as the lowest legal card of its suit.
 */
export function playablePrefix(deal: Deal, contract: string, declarer: Seat, cards: string[]): string[] {
  const ok: string[] = []
  for (const c of cards) {
    const st = replay(deal, contract, declarer, ok)
    if (st.done) break
    const legal = legalCards(st)
    const card = c[1] === 'x' ? legal.filter((l) => l[0] === c[0]).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0] : c
    if (!card || !legal.includes(card)) break
    ok.push(card)
  }
  return ok
}

/**
 * Where play starts: the position the question describes, else after its opening lead.
 * real = the real cards (kept with the solution) – used only with the real deal, never a random one.
 */
export function startOf(b: Board, deal: Deal, contract: string, declarer: Seat, real?: string[]) {
  const seq = !deal.random.length && real?.length ? real : b.played?.length ? b.played : b.lead ? [b.lead] : []
  return playablePrefix(deal, contract, declarer, seq)
}

/**
 * Which side the question puts the player on: 'declarer' or 'defence', read from its text
 * ("against your contract" / "plan the play" vs "partner leads" / "plan the defence").
 */
export function questionSide(text: string): 'declarer' | 'defence' {
  if (/against your|your contract|plan the play/i.test(text)) return 'declarer'
  if (/defen|against (south|north|east|west)|you lead|partner leads|should (west|east) play/i.test(text)) return 'defence'
  return 'declarer'
}

const SYM: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' }
const showPlayed = (c: string) => SYM[c[0]] + (c[1] === 'T' ? '10' : c[1])

/** The play as an answer to write: the result, then every trick in order with its winner. */
export function playText(
  contract: string,
  declarer: Seat,
  tricks: { cards: PlayedCard[]; winner: Seat }[],
  declarerTricks: number,
): string {
  const diff = declarerTricks - (Number(contract[0]) + 6)
  const strain = contract[1] === 'N' ? 'NT' : SYM[contract[1]]
  const result = diff === 0 ? 'בוצע בדיוק' : diff > 0 ? `בוצע +${diff}` : `נכשל ב-${-diff}`
  const lines = tricks.map(
    (t, i) =>
      `${i + 1}. ${t.cards.map((p) => `${seatName[p.seat]} ${showPlayed(p.card)}`).join(', ')} – זוכה ${seatName[t.winner]}`,
  )
  return [
    `שיחקתי את הבורד: ${contract[0]}${strain}${contract.slice(2)} של ${seatName[declarer]} – ${result} (${declarerTricks} לקיחות לכרוז).`,
    'מהלך המשחק:',
    ...lines,
  ].join('\n')
}

/** A play written by playText, wherever it sits in an answer. */
const PLAY_BLOCK = /שיחקתי את הבורד:[^\n]*\nמהלך המשחק:(?:\n\d+\. [^\n]*)*/g

/** The answer with this play in place of any earlier one; the player's own words are kept. */
export function withPlayText(answer: string, play: string): string {
  const own = answer.replace(PLAY_BLOCK, '').replace(/\n{3,}/g, '\n\n').trim()
  return own ? `${own}\n\n${play}` : play
}
