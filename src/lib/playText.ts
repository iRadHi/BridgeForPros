/**
 * The cards a question's text says were played ("West leads the ♠K, which holds, then the ♠8 to dummy's
 * ace…"), read by rules – no AI. Play is replayed trick by trick: each card goes to the seat named (or
 * the seat whose known hand holds it), seats the text skips play a small card of the suit led, and a
 * trick's winner leads the next. Reading stops at the first thing it can't place for sure (a discard of
 * an unnamed suit, "four rounds of trumps", a seat out of turn…), so what comes out is always a
 * prefix the text supports. A card the text doesn't name is 'Sx' (a small spade) unless the hand is
 * known; the play table plays it as the lowest card of the suit.
 */
import { SEATS, nextSeat, type Board, type Seat } from './board'
import { RANK_ORDER, cardsOf, completeDeal, maskPlayed, playablePrefix, trickWinner, trumpOf, type PlayedCard } from './play'

const RANKWORD: Record<string, string> = {
  ace: 'A', king: 'K', queen: 'Q', jack: 'J', knave: 'J', ten: 'T', nine: '9', eight: '8', seven: '7', six: '6', five: '5', four: '4', three: '3', two: '2', // prettier-ignore
}
const SUITWORD: Record<string, string> = { spade: 'S', heart: 'H', diamond: 'D', club: 'C' }
const SYM: Record<string, string> = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' }
const RANKS_RE = 'ace|king|queen|jack|knave|ten|nine|eight|seven|six|five|four|three|two'
const SUITS_RE = 'spade|heart|diamond|club'
const NUMWORD: Record<string, string> = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', '10': 'ten', '9': 'nine', '8': 'eight', '7': 'seven', '6': 'six', '5': 'five', '4': 'four', '3': 'three', '2': 'two' } // prettier-ignore

const partner = (s: Seat) => nextSeat(nextSeat(s))
const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2

/** One card the text mentions: suit and rank may be missing ('x' = small); owner = whose card the words say. */
interface Mention {
  suit?: string
  rank?: string
  owner?: Seat
  at: number
}

type Verb = 'lead' | 'ruff' | 'discard' | 'follow' | 'play' | 'win' | 'holds' | 'low' | 'stop'

/** Text → plain words: symbols spelled out, "♠Q" → "queen of spades", lists of ranks given each a suit. */
export function normalize(text: string): string {
  let t = ' ' + text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ') + ' '
  t = t.replace(/([♠♥♦♣])\s?(10|[AKQJ2-9])\b/g, (_, s: string, r: string) => `the ${NUMWORD[r]} of ${SYM[s]}`)
  t = t.replace(/\bthe the\b/gi, 'the')
  // The OCR often reads "you" as "vou" and "plan" as "pian".
  t = t.replace(/\bvou(r?)\b/gi, 'you$1').replace(/\bpian\b/gi, 'plan')
  // Contracts and bids aren't cards: "South's four heart contract", "three no trumps", "a small slam" (but "discard two clubs" is).
  t = t.replace(/(?<!\b(?:discard|discards|discarding|throw|throws|throwing) )\b(one|two|three|four|five|six|seven)\s+(no[- ]?trumps?|spades?|hearts?|diamonds?|clubs?)\b/gi, 'a contract')
  t = t.replace(/\b(small|grand) slam\b/gi, 'slam')
  // "the spade jack" → "the jack of spades".
  t = t.replace(new RegExp(String.raw`\b(${SUITS_RE}) (${RANKS_RE}|deuce)\b(?! of)`, 'gi'), (_, suit: string, r: string) => `${r} of ${suit}s`)
  t = t.replace(/\bdeuce\b/gi, 'two')
  // "the queen, king and ace" (no suit) → "the queen, the king and the ace".
  t = t.replace(new RegExp(String.raw`\bthe ((?:${RANKS_RE})(?:\s*,\s*(?:${RANKS_RE}))*\s*,?\s+and\s+(?:${RANKS_RE}))\b(?! of)`, 'gi'), (_, ranks: string) =>
    ranks.split(/\s*,\s*|\s+and\s+/).map((r) => 'the ' + r).join(', '),
  )
  // "the five and the nine of diamonds" (not "dummy's ace and the nine…") → "the five and nine of diamonds".
  t = t.replace(new RegExp(String.raw`\bthe (${RANKS_RE}) and the (${RANKS_RE}) of\b`, 'gi'), 'the $1 and $2 of')
  // "the king, ace and queen of spades" → each with its suit.
  const list = new RegExp(String.raw`\b((?:${RANKS_RE})(?:\s*,\s*(?:${RANKS_RE}))*\s*,?\s+and\s+(?:${RANKS_RE}))\s+of\s+(${SUITS_RE})s?\b`, 'gi') // prettier-ignore
  t = t.replace(list, (_, ranks: string, suit: string) =>
    ranks
      .split(/\s*,\s*|\s+and\s+/)
      .map((r) => `${r.replace(/^the\s+/i, '')} of ${suit}s`)
      .join(' and '),
  )
  // "the ace and another club" → "the ace of clubs and another club".
  t = t.replace(new RegExp(String.raw`\b(${RANKS_RE}) and another (${SUITS_RE})\b`, 'gi'), '$1 of $2s and another $2')
  // "king, knave and a third round of clubs" → "king of clubs, jack of clubs and a small club".
  t = t.replace(new RegExp(String.raw`\b((?:${RANKS_RE})(?:\s*,\s*(?:${RANKS_RE}))*)\s+and a (?:second|third|fourth|fifth) round of (${SUITS_RE})s\b`, 'gi'), (_, ranks: string, suit: string) =>
    [...ranks.split(/\s*,\s*/).map((r) => `the ${r} of ${suit}s`), `a small ${suit}`].join(', '),
  )
  // "the diamond return won by the king", "the six of clubs return is covered by declarer's knave".
  t = t.replace(new RegExp(String.raw`\bthe ((?:(?:${RANKS_RE}) of )?)(${SUITS_RE})s? return (?:(?:is|was) )?(?:won|taken|covered) by\b`, 'gi'), (_, rank: string, suit: string) =>
    rank ? `the ${rank}${suit}s is returned to` : `a ${suit} is returned to`,
  )
  // "After ruffing South's queen": South played it, you ruffed.
  t = t.replace(new RegExp(String.raw`\bafter ruffing (south|north|east|west|dummy|declarer)'s (${RANKS_RE})\b`, 'gi'), '$1 plays the $2, you ruff')
  // "the queen of clubs on which West discards…": two plays.
  t = t.replace(/([^,\s]) on which\b/gi, '$1, on which')
  t = t.replace(/\b(second|third) and (third|fourth) rounds? of\b/gi, '$1-$2 round of')
  // "you continue hearts" → "you continue with a small heart".
  t = t.replace(new RegExp(String.raw`\b(continues?) (${SUITS_RE})s\b`, 'gi'), '$1 with a small $2')
  // "you throw the club from dummy": dummy's discard.
  t = t.replace(new RegExp(String.raw`\byou (?:throw|discard) (?:the|a) (${SUITS_RE}) from (?:dummy|the table)\b`, 'gi'), 'dummy throws a $1')
  // "When you lead the last diamond from dummy East throws…": two plays.
  t = t.replace(new RegExp(String.raw`\bthe last (${SUITS_RE}) from dummy\b`, 'gi'), 'a $1 from dummy')
  t = t.replace(/\b(from dummy) (?=(?:north|south|east|west) (?:throws|discards|plays|follows)\b)/gi, '$1, ')
  // "the queen is run and you allow it to win": it holds.
  t = t.replace(/\b(?:you|he|she|declarer|partner|north|south|east|west) allows? it to win\b/gi, 'it holds')
  // "West startles you by discarding…": you did nothing.
  t = t.replace(/\b(\w+s) you by\b/gi, '$1 by')
  // "a second round of trumps won by South's ace" → "a trump to South's ace".
  t = t.replace(/\ba (?:second|third|further|final) round of (trump|spade|heart|diamond|club)s (?:is |was )?won by\b/gi, 'a $1 is led to')
  // "West discards a spade when you return the three of hearts": the lead comes first.
  t = t.replace(
    /(\b(?:your partner|partner|north|south|east|west)\s+(?:discards|throws)\s[^.,;]*?)\s+when\s+((?:you|declarer|the declarer|he|north|south|east|west)\s+(?:leads?|returns?|cash|cashes|plays?)\b[^.,;]*)/gi,
    '$2, $1',
  )
  return t
}

/** The text up to its question, as plain words. */
const storyOf = (text: string) =>
  normalize(text).split(/\?|\b(?:how (?:do|should|would|will) you|what (?:now|next|do|is|should|card)|which card|plan the (?:play|defence))\b/i)[0]

/** The first card the story names that isn't among these cards ("the eight" = an eight of any suit). */
export function missingCard(text: string, cards: string[]): string | undefined {
  const named = new RegExp(String.raw`(?:\bthe|\bwith|'s|\byour|\bhis)\s+(${RANKS_RE})\b(?: of (${SUITS_RE})s?\b)?`, 'gi')
  for (const [words, rank, suit] of storyOf(text).matchAll(named))
    if (!cards.some((c) => c[1] === RANKWORD[rank.toLowerCase()] && (!suit || c[0] === SUITWORD[suit.toLowerCase()]))) return words
}

/** Seat words → seats, for this deal (you = hero). */
function seatWord(w: string, hero: Seat | null, declarer: Seat, last: Seat | null): Seat | undefined {
  const s = w.toLowerCase().replace(/'s$/, '')
  if (/^(north|south|east|west)$/.test(s)) return s[0].toUpperCase() as Seat
  if (s === 'dummy' || s === 'the table' || s === 'table') return partner(declarer)
  if (s === 'declarer' || s === 'the declarer') return declarer
  if (s === 'you' || s === 'your') return hero ?? undefined
  if (s === 'his partner' && last) return partner(last)
  if (s === 'partner' || s === 'your partner' || s === 'his partner') return hero ? partner(hero) : undefined
  if (s === 'he' || s === 'his') return last ?? undefined
  return undefined
}

const SEAT_RE = String.raw`(?:your partner|his partner|partner|the declarer|declarer|dummy|the table|north|south|east|west|you|he)`
const OWNER_RE = String.raw`(?:(your partner|his partner|partner|declarer|dummy|north|south|east|west)'s|(your|his))`

/** The verb a clause is about. */
function verbOf(c: string): Verb | null {
  if (/\b(draws?|drew|draw) (the )?(remaining )?trumps|\brounds of trumps\b|\b(two|three|four|five) (further |more )?rounds\b|\brounds? of (spades|hearts|diamonds|clubs) are\b/i.test(c)) return 'stop'
  if (/\bover-?ruff/i.test(c)) return 'ruff'
  if (/\bruff|\btrumps (a|his|the)\b/i.test(c)) return 'ruff'
  if (/\bdiscard|\bthrow|\bthrew|\bshed|\bshows? out|\blet go|\bspare\b/i.test(c)) return 'discard'
  if (/\b(holds?|allowed to hold)\b/i.test(c) && !/\b(hold|holds) (the )?(ace|king|queen)/i.test(c)) return 'holds'
  if (/\bwins?\b|\bwon\b|\bwinning\b|\bcaptur|\btakes?\b|\btaken\b/i.test(c)) return 'win'
  if (/\blow from (both hands|dummy|the table|hand)|\bplay(s|ing)? low\b|\bduck/i.test(c)) return 'low'
  if (/\bfollow/i.test(c)) return 'follow'
  if (/\bis (now )?played\b(?! (?:from|by|in|on)\b)|\blead|\bled\b|\bswitch|\breturn|\bcontinue|\bexit|\bcash|\bplays? off|\btries|\btry\b|\bruns?\b|\bcrosses|\benters|\bfinesse|\btest/i.test(c)) return 'lead'
  if (/\bplay|\bencourag|\bproduc|\bdrops?\b|\bcalls? for|\b(go|goes|went|going) up|\bcover|\bovertake|\bfells?\b/i.test(c)) return 'play'
  return null
}

/** Card mentions in a clause, in order. */
function mentionsOf(c: string, ctx: { hero: Seat | null; declarer: Seat; last: Seat | null; trump: string | null }): Mention[] {
  const out: Mention[] = []
  const spans: [number, number][] = []
  const owner = (pre: string | undefined, pron: string | undefined) =>
    pre ? seatWord(pre, ctx.hero, ctx.declarer, ctx.last) : pron ? seatWord(pron, ctx.hero, ctx.declarer, ctx.last) : undefined
  const full = new RegExp(String.raw`(?:${OWNER_RE}\s+)?(?:the\s+)?(${RANKS_RE}) of (${SUITS_RE}|trump)s?\b`, 'gi')
  for (const m of c.matchAll(full)) {
    spans.push([m.index!, m.index! + m[0].length])
    out.push({
      rank: RANKWORD[m[3].toLowerCase()],
      suit: m[4].toLowerCase() === 'trump' ? (ctx.trump ?? undefined) : SUITWORD[m[4].toLowerCase()],
      owner: owner(m[1], m[2]),
      at: m.index!,
    })
  }
  const taken = (i: number) => spans.some(([a, z]) => i >= a && i < z)
  // A rank alone ("dummy's ace", "the knave", "with the nine").
  const bare = new RegExp(String.raw`(?:${OWNER_RE}\s+|\bthe\s+|\bwith\s+(?:the\s+)?)(${RANKS_RE})\b(?! of)`, 'gi')
  for (const m of c.matchAll(bare)) if (!taken(m.index!)) out.push({ rank: RANKWORD[m[3].toLowerCase()], owner: owner(m[1], m[2]), at: m.index! })
  // "a small club", "another spade", "a trump", "a second spade".
  const small = new RegExp(String.raw`\b(?:a|another|a second|a further|a middle|your (?:small|last)|a small|a low|small|low|dummy's (?:second|third|fourth|last))\s+(?:small\s+|low\s+)?(${SUITS_RE}|trump)\b(?!\s+(?:suit|contract|slam|game|leads?|ruffs?|switch|stopper|losers?|finesse|tricks?)\b)`, 'gi') // prettier-ignore
  for (const m of c.matchAll(small))
    out.push({ rank: 'x', suit: m[1].toLowerCase() === 'trump' ? (ctx.trump ?? undefined) : SUITWORD[m[1].toLowerCase()], at: m.index! })
  return out.sort((a, z) => a.at - z.at)
}

/** Who "you" are: the defender whose hand the question shows, the leader if "you lead", else declarer. */
export function heroOf(b: Board, declarer: Seat, text: string): Seat {
  const lho = nextSeat(declarer)
  const shownDef = [lho, partner(lho)].filter((s) => b.hands[s])
  if (shownDef.length === 1) return shownDef[0]
  if (!shownDef.length && b.hands[declarer]) return declarer
  if (/\byour (opening )?lead\b|\byou (make a .*?|try the|)\s*(opening )?lead|\byou lead\b/i.test(text)) return lho
  if (/\byour partner('s)? lead/i.test(text)) return partner(lho)
  return declarer
}

/**
 * The cards played, as the text tells it (from the opening lead). [] = nothing usable.
 * full = the whole deal, when the solution shows it: then every named card has a known owner.
 */
export const readPlay = (b: Board, full?: Board['hands']): string[] => readStory(b, full).cards

/** The same, with the first piece of the text the reading isn't sure of (unread = undefined: all of it was read). */
export function readStory(b: Board, full?: Board['hands']): { cards: string[]; unread?: string } {
  if (!b.contract || !b.declarer || !b.text) return { cards: [], unread: b.text }
  const declarer = b.declarer
  const trump = trumpOf(b.contract)
  const hero = heroOf(b, declarer, b.text)
  const held: Partial<Record<Seat, Set<string>>> = {}
  for (const s of SEATS) {
    const h = full?.[s] ?? b.hands[s]
    if (h) held[s] = new Set(cardsOf(h))
  }
  const holder = (card: string) => SEATS.find((s) => held[s]?.has(card))

  const played: string[] = []
  let trick: PlayedCard[] = []
  let turn = nextSeat(declarer)
  let lastSuit: string | undefined
  let last: Seat | null = null

  /** Small cards put in for seats the text skipped, in this sentence: a card named later may belong there. */
  let fillers: { index: number; seat: Seat; trickStart: number; guess?: boolean }[] = []
  let trickStart = 0
  const ledSuit = () => trick[0]?.card[0]
  const lowest = (s: Seat, suit: string) =>
    [...(held[s] ?? [])].filter((c) => c[0] === suit).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]

  /** Put a card down for the seat to move. false = it can't be. */
  const put = (card: string): boolean => {
    const h = held[turn]
    if (h) {
      if (card[1] === 'x') {
        const real = lowest(turn, card[0])
        if (!real) return false
        card = real
      }
      if (!h.has(card)) return false
      const led = ledSuit()
      if (led && card[0] !== led && [...h].some((c) => c[0] === led)) return false
      h.delete(card)
    }
    played.push(card)
    trick.push({ seat: turn, card })
    lastSuit = card[0]
    if (trick.length === 4) {
      turn = trickWinner(trick, trump)
      trick = []
      trickStart = played.length
    } else turn = nextSeat(turn)
    return true
  }
  /**
   * A card named after the seat already got a small card ("the six of hearts to the ace, your partner
   * playing the three") replaces that small card, if no trick changes hands. In the trick being played,
   * or the one just finished; older = an earlier trick of this sentence ("the ace and king of clubs,
   * your partner playing the two and five").
   */
  const backfill = (seat: Seat, card: string, older: boolean, discard = false): boolean => {
    const recent = trick.length ? trickStart : trickStart - 4
    // A discard named belongs to the last trick it can.
    const f = (discard ? [...fillers].reverse() : fillers).find((x) => x.seat === seat && (older ? x.trickStart < trickStart : x.trickStart === recent) && !(discard && played[x.trickStart][0] === card[0]))
    if (!f) return false
    const was = played[f.index]
    const h = held[seat]
    if (card[1] === 'x') {
      if (was[0] === card[0]) return true
      if (h) {
        const low = lowest(seat, card[0])
        if (!low) return false
        card = low
      }
    }
    if (h && !h.has(card)) return false
    const led = played[f.trickStart][0]
    // Another suit: a discard, so never in place of a known hand's card that followed suit.
    if (h && (card[0] === led) !== (was[0] === led)) return false
    const cards = played.slice(f.trickStart, f.trickStart + 4)
    const seats = [...Array(4)].reduce<Seat[]>((a, _, i) => [...a, i ? nextSeat(a[i - 1]) : seatOfIndex(f.trickStart)], [])
    const winner = (own: string) =>
      trickWinner(cards.map((c, i) => ({ seat: seats[i], card: i === f.index - f.trickStart ? own : c })), trump)
    if (winner(was) !== winner(card)) return false
    if (h) {
      h.add(was)
      h.delete(card)
    }
    played[f.index] = card
    const now = trick.find((p) => p.seat === seat)
    if (now && f.trickStart === trickStart) now.card = card
    fillers = fillers.filter((x) => x !== f)
    return true
  }
  /** Who played the card at this index (replaying the tricks). */
  const seatOfIndex = (index: number): Seat => {
    let t = nextSeat(declarer)
    let cur: PlayedCard[] = []
    for (let i = 0; i < index; i++) {
      cur.push({ seat: t, card: played[i] })
      if (cur.length === 4) {
        t = trickWinner(cur, trump)
        cur = []
      } else t = nextSeat(t)
    }
    return t
  }
  /** A seat the text skips: a small card of the suit led. */
  const filler = () => {
    const led = ledSuit()
    if (!led) return false
    const h = held[turn]
    let suit = led
    if (h && ![...h].some((c) => c[0] === led)) {
      // Out of the suit: a small card of the longest side suit, until the text says which.
      const count = (s: string) => [...h].filter((c) => c[0] === s).length
      suit = [...'SHDC'].filter((s) => s !== trump && count(s)).sort((a, z) => count(z) - count(a))[0]
      if (!suit) return false
    }
    fillers.push({ index: played.length, seat: turn, trickStart, guess: suit !== led })
    if (!put(suit + 'x')) return false
    lastSuit = led
    return true
  }
  /** Bring play round to this seat (filling skipped seats); a lead finishes the trick first. */
  const reach = (seat: Seat, leading: boolean): boolean => {
    if (leading && trick.length) {
      // A lead by the seat already to lead after this trick: finish the trick with small cards.
      while (trick.length) if (!filler()) return false
    }
    if (!trick.length) {
      if (seat === turn) return true
      // Declarer plays dummy's cards too: "you lead" may come from either hand.
      return sameSide(seat, declarer) && sameSide(turn, declarer) && (seat === declarer || seat === partner(declarer))
    }
    for (let i = trick.length; i < 4 && turn !== seat; i++) if (!filler()) return false
    return turn === seat
  }

  /** How many cards of the suit the side on lead can't see, and hasn't seen played. */
  const unseen = (suit: string) =>
    13 - [turn, partner(turn)].reduce((n, s) => n + [...(held[s] ?? [])].filter((c) => c[0] === suit).length, 0) - played.filter((c) => c[0] === suit).length
  /**
   * The side on lead plays a winner of the suit – from the hand on lead, else a small one to the other
   * hand's. shown = what a defender who is out of the suit plays instead.
   */
  const playRound = (suit: string, shown: Partial<Record<Seat, string>> = {}): boolean => {
    const from = turn
    const to = partner(from)
    if (!held[from] || !held[to]) return false
    const best = (s: Seat) => [...held[s]!].filter((c) => c[0] === suit).sort((a, z) => RANK_ORDER(a) - RANK_ORDER(z))[0]
    const theirs = Object.values(RANKWORD)
      .map((x) => suit + x)
      .filter((c) => !held[from]!.has(c) && !held[to]!.has(c) && !played.includes(c))
      .sort((a, z) => RANK_ORDER(a) - RANK_ORDER(z))[0]
    const wins = (c: string | undefined) => !!c && (!theirs || RANK_ORDER(c) < RANK_ORDER(theirs))
    const next = () => (shown[turn] ? put(shown[turn]!) : filler())
    if (wins(best(from))) {
      if (!put(best(from))) return false
    } else if (!wins(best(to)) || !put(suit + 'x') || !next() || !put(best(to))) return false
    while (trick.length) if (!next()) return false
    return true
  }

  // The opening lead the coach checked comes first; the text's own mention of it is skipped.
  if (b.lead && b.lead.length === 2 && b.lead[1] !== 'x') {
    if (!held[turn] || held[turn]!.has(b.lead)) put(b.lead)
  }
  let leadSkipped = !played.length

  // The narrative ends where the question starts.
  const story = storyOf(b.text)
  // "Ace of spades, four, five, three. Two of spades, six, jack, ten.": each trick's cards in order.
  const listed = new RegExp(String.raw`^\W*(?:the )?(${RANKS_RE}) of (${SUITS_RE})s?((?:,\s*(?:${RANKS_RE}))*),?\s*\.?\s*$`, 'i')
  const tricks = story.split(/(?<=\.)\s+/).filter((x) => x.trim())
  if (tricks.length && tricks.every((x) => listed.test(x)) && tricks.some((x) => x.includes(','))) {
    for (const x of tricks) {
      const [, first, suit, rest] = listed.exec(x)!
      for (const rank of [first, ...rest.split(/,\s*/).filter(Boolean)]) {
        const card = SUITWORD[suit.toLowerCase()] + RANKWORD[rank.trim().toLowerCase()]
        if (!(played.length === 1 && played[0] === card) && !put(card)) return { cards: played, unread: x }
      }
    }
    return { cards: played }
  }
  const clauses = story.split(/(?<=[.;:!])\s+|,\s+|\s+(?:and then|then|and|but|when|while|after which)\s+/i)
  let prevVerb: Verb | null = null
  /** A clause passed over that may describe play. */
  let doubt: string | undefined
  /** The clause before cashed cards: more cards listed after it are leads too ("the king and ace of spades"). */
  let cashing = false
  /** Leads made since the last clause with a verb of its own. */
  let leads = 0
  /** Who made the last lead: a clause going on from a lead leads again only for that seat. */
  let lastLeader: Seat | null = null
  let prevSubject: Seat | undefined

  const sentences = story.split(/(?<=[.;!])\s+/)
  let sentenceAt = 0
  for (const [at, clause] of clauses.entries()) {
    if (!/\w/.test(clause) || /^\W*(?:and|but|then|so)\W*$/i.test(clause)) continue
    // What you make of the hand isn't play.
    if (/\bas (?:though|if)\b/i.test(clause)) continue
    // A new sentence: small cards put in before it stay put (not a discard nobody named yet).
    const sIdx = sentences.findIndex((x) => x.includes(clause))
    if (sIdx > sentenceAt) {
      sentenceAt = sIdx
      // ("Partner encourages with the nine" is still about the trick before.)
      if (!/\bencourag|\bon this trick\b/i.test(clause)) fillers = fillers.filter((x) => x.guess)
    }
    // A clause with no verb goes on with the last one ("…the ace of clubs, then the two").
    const own = verbOf(clause)
    const verb: Verb | null = own ?? prevVerb
    if (verb === 'stop') {
      // "you continue with two further rounds of diamonds", "draw three more rounds of trumps", "draw
      // trumps in two rounds", "draw trumps, East discarding a spade on the second round".
      const r = /\b(two|three|four)\s+(?:further |more )?rounds of (trump|spade|heart|diamond|club)s?\b/i.exec(clause)
      const followed = /\bfollows? to (two|three|four) rounds\b/i.exec(clause)
      const draws = /\bdraws? (?:the )?trumps(?: in (two|three|four) rounds)?\W*$/i.exec(clause)
      const suit = r ? (r[2].toLowerCase() === 'trump' ? trump : SUITWORD[r[2].toLowerCase()]) : followed ? ledSuit() : draws && trump
      if (!suit) return { cards: played, unread: clause }
      let n = Number(RANKWORD[(r ?? followed ?? draws)?.[1]?.toLowerCase() ?? '']) - (followed ? 1 : 0)
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      const leader = turn
      let out: { seat: Seat; card: string; from: number } | undefined
      if (draws && !draws[1]) {
        // As many rounds as the longer defender has: from the hands, or from who shows out when.
        const theirs = [nextSeat(turn), nextSeat(partner(turn))]
        const count = (s: Seat) => [...held[s]!].filter((c) => c[0] === suit).length
        const show = new RegExp(String.raw`\b(${SEAT_RE}) (?:discard|throw|shedd)ing a (${SUITS_RE}) on the (second|third) round\b`, 'i').exec(clauses[at + 1] ?? '')
        const seat = show && seatWord(show[1], hero, declarer, last)
        if (theirs.every((s) => held[s])) n = Math.max(...theirs.map(count))
        else if (show && seat && theirs.includes(seat)) {
          const had = show[3].toLowerCase() === 'second' ? 1 : 2
          n = Math.max(had, unseen(suit) - had)
          out = { seat, card: SUITWORD[show[2].toLowerCase()] + 'x', from: had }
          clauses[at + 1] = ''
        }
      }
      // "East discarding three clubs": a defender nobody sees didn't follow throughout.
      if (!out && verbOf(clauses[at + 1] ?? '') === 'discard' && !SEATS.every((s) => held[s])) return { cards: played, unread: clause }
      if (!n) return { cards: played, unread: clause }
      for (let k = 0; k < n; k++) if (!playRound(suit, out && k >= out.from ? { [out.seat]: out.card } : {})) return { cards: played, unread: clause }
      if (!sameSide(turn, leader)) return { cards: played, unread: clause }
      prevVerb = 'lead'
      continue
    }
    // "East ruffs the second round of hearts", "East discards hearts on the second and third round of trumps":
    // the rounds before it too. ("You play on hearts" just before says no more than that.)
    const nth = (c: string) => {
      const ruffs = new RegExp(String.raw`\b(${SEAT_RE}) ruffs the (second|third) round of (${SUITS_RE})s\b`, 'i').exec(c)
      const throws = new RegExp(String.raw`\b(${SEAT_RE}) (?:discards|throws) (${SUITS_RE})s on the second-third round of trumps\b`, 'i').exec(c)
      // "East discards a heart on the second spade".
      const one = new RegExp(String.raw`\b(${SEAT_RE}) (?:discards|throws) an? (${SUITS_RE}) on the (second|third) (?:round of )?(${SUITS_RE}|trump)s?\b`, 'i').exec(c)
      const seat = seatWord((ruffs ?? throws ?? one)?.[1] ?? '', hero, declarer, last)
      if (!seat || !trump) return null
      if (one) {
        const from = one[3].toLowerCase() === 'second' ? 1 : 2
        return { seat, suit: one[4].toLowerCase() === 'trump' ? trump : SUITWORD[one[4].toLowerCase()], card: SUITWORD[one[2].toLowerCase()] + 'x', from, n: from + 1 }
      }
      return ruffs
        ? { seat, suit: SUITWORD[ruffs[3].toLowerCase()], card: trump + 'x', from: ruffs[2].toLowerCase() === 'second' ? 1 : 2, n: ruffs[2].toLowerCase() === 'second' ? 2 : 3 }
        : { seat, suit: trump, card: SUITWORD[throws![2].toLowerCase()] + 'x', from: 1, n: 3 }
    }
    const on = /\bplays? on (spade|heart|diamond|club)s\W*$/i.exec(clause)
    if (on && nth(clauses[at + 1] ?? '')?.suit === SUITWORD[on[1].toLowerCase()]) continue
    const rounds = nth(clause)
    if (rounds && !played.slice(1).some((c) => c[0] === rounds.suit && rounds.suit !== trump)) {
      // The lead was the first round: the side that goes on with the suit won it, as cheaply as it could.
      const first = played.length === 1 && ledSuit() === rounds.suit ? 1 : 0
      while (trick.length) {
        const top = trick.find((p) => p.seat === trickWinner(trick, trump))!
        const over = first && trick.some((p) => p.seat === partner(turn)) && !sameSide(top.seat, turn) && held[turn]
          ? [...held[turn]!].filter((c) => c[0] === rounds.suit && RANK_ORDER(c) < RANK_ORDER(top.card)).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
          : undefined
        if (!(over && !sameSide(turn, rounds.seat) ? put(over) : filler())) return { cards: played, unread: clause }
      }
      if (sameSide(turn, rounds.seat)) return { cards: played, unread: clause }
      for (let k = first; k < rounds.n; k++) if (!playRound(rounds.suit, k >= rounds.from ? { [rounds.seat]: rounds.card } : {})) return { cards: played, unread: clause }
      if (rounds.seat !== hero) last = rounds.seat
      prevVerb = verb
      prevSubject = rounds.seat
      continue
    }
    if (own) cashing = own === 'lead' && /\bcash|\bplays? off/i.test(clause)
    if (own === 'lead') leads = 0
    const seatsAt = [...clause.matchAll(new RegExp(String.raw`\b${SEAT_RE}\b(?!'s)`, 'gi'))].map((m) => ({
      at: m.index!,
      seat: seatWord(m[0], hero, declarer, last),
    }))
    const subject = seatsAt[0]?.seat ?? (own ? undefined : prevSubject)
    const ms = mentionsOf(clause, { hero, declarer, last, trump })
    /** The seat named last before this point ("your partner plays the knave and declarer wins with the king"). */
    const before = (at: number) => seatsAt.filter((x) => x.at < at).pop()?.seat
    /** "the two is played from dummy", "won by South". */
    const after = /\b(?:from|by)\s+(dummy|the table|declarer|north|south|east|west)\b/i.exec(clause)
    const passive = after ? seatWord(after[1], hero, declarer, last) : undefined
    // "he" is a third person: never "you".
    const third = seatsAt.filter((x) => !/^(you|your)$/i.test(clause.slice(x.at, x.at + 4).trim())).pop()?.seat
    if (third && third !== hero) last = third
    prevVerb = verb
    prevSubject = subject
    // "You overtake", "declarer wins in dummy": the lowest card that beats the trick so far.
    if ((/\bovertak/i.test(clause) || verb === 'win') && !ms.length && trick.length) {
      const led = ledSuit()
      const where = /\bin (dummy|hand)\b/i.exec(clause)
      const seat = where ? (where[1] === 'dummy' ? partner(declarer) : declarer) : (subject ?? turn)
      if (!led || !reach(seat, false) || !held[seat]) return { cards: played, unread: clause }
      const top = trick.filter((p) => p.card[0] === led).sort((a, z) => RANK_ORDER(a.card) - RANK_ORDER(z.card))[0]
      const over = [...held[seat]!].filter((c) => c[0] === led && RANK_ORDER(c) < RANK_ORDER(top.card)).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
      if (!over || !put(over)) return { cards: played, unread: clause }
      continue
    }

    if (verb === 'low' && !ms.length) {
      // "you play low from dummy", "playing low from both hands".
      const seats = /both hands/i.test(clause) ? 2 : 1
      for (let i = 0; i < seats; i++) {
        if (!trick.length) return { cards: played, unread: clause }
        if (!filler()) return { cards: played, unread: clause }
      }
      continue
    }
    if (verb === 'follow' && !ms.length) {
      // "both opponents follow", "East following suit".
      if (/\bboth\b|\ball\b/i.test(clause)) {
        while (trick.length) if (!filler()) return { cards: played, unread: clause }
      } else if (subject) {
        // Their small card is already down.
        if (fillers.some((f) => f.seat === subject && f.trickStart === (trick.length ? trickStart : trickStart - 4))) continue
        if (!reach(subject, false) || !filler()) return { cards: played, unread: clause }
      }
      continue
    }
    if (verb === 'discard' && !ms.length && !own) continue
    // "(you play off two winners) and discard two clubs from your hand": already put in, as the longest suit.
    const several = own === 'discard' && !ms.length ? new RegExp(String.raw`\b(two|three) (${SUITS_RE})s\b`, 'i').exec(clause) : null
    if (several) {
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      const thrown = fillers.filter((f) => f.guess && f.seat === (subject ?? hero) && played[f.index][0] === SUITWORD[several[2].toLowerCase()])
      if (thrown.length !== Number(RANKWORD[several[1].toLowerCase()])) return { cards: played, unread: clause }
      continue
    }
    if (verb === 'discard' && !ms.length) {
      // "West shows out(, discarding a spade)": which card, if it's told, comes in the next words.
      const out = own && /\bshow(?:s|ed|ing)? out\b/i.test(clause) && subject
      const lastTrick = played.slice(trickStart - 4, trickStart)
      if (out && !trick.length && lastTrick.some((c, i) => c[0] !== lastTrick[0][0] && seatOfIndex(trickStart - 4 + i) === out)) continue
      if (!out || !trick.length || !held[out] || [...held[out]!].some((c) => c[0] === ledSuit())) return { cards: played, unread: clause }
      if (trick.some((p) => p.seat === out)) continue
      if (!reach(out, false) || !filler()) return { cards: played, unread: clause }
      continue
    }
    // "You test the hearts": a small one from the hand to move.
    const tested = own ? /\btests? (?:the )?(spade|heart|diamond|club)s\b/i.exec(clause) : null
    if (tested && !(ms[0]?.at < tested.index)) {
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      if (!put(SUITWORD[tested[1].toLowerCase()] + 'x')) return { cards: played, unread: clause }
      if (!ms.length) continue
    }
    if (verb === 'ruff' && !ms.length) {
      if (!own) continue
      // "dummy ruffing the third round": the card put in for it when that trick was filled was the ruff.
      const g = trick.length ? undefined : fillers.find((f) => f.guess && f.seat === subject && f.trickStart === trickStart - 4)
      const small = g && trump && held[g.seat] && lowest(g.seat, trump)
      if (g && small) {
        held[g.seat]!.add(played[g.index])
        held[g.seat]!.delete(small)
        played[g.index] = small
        fillers = fillers.filter((f) => f !== g)
        turn = trickWinner(played.slice(trickStart - 4, trickStart).map((card, i) => ({ seat: seatOfIndex(trickStart - 4 + i), card })), trump)
        continue
      }
      // "which declarer ruffs", "South ruffs".
      if (!trump || !trick.length) return { cards: played, unread: clause }
      const who = /\bin dummy\b/i.test(clause) ? partner(declarer) : /\bin hand\b/i.test(clause) ? declarer : (subject ?? turn)
      if (!reach(who, false)) return { cards: played, unread: clause }
      if (!put(trump + 'x')) return { cards: played, unread: clause }
      continue
    }

    // "the five on your king": the king was played first when its seat comes first in the trick.
    if (ms.length === 2 && ms[1].owner && /\s(on|under)\s*$/i.test(clause.slice(0, ms[1].at))) {
      const other = before(ms[0].at) ?? subject
      const order = (s: Seat) => (SEATS.indexOf(s) - SEATS.indexOf(turn) + 4) % 4
      if (other && order(ms[1].owner) < order(other)) {
        ms[0].owner ??= other
        ms.reverse()
      }
    }
    // "On the ten of clubs West discards the seven of diamonds", "West throws the nine of diamonds on the
    // king of clubs": the card it's thrown on is led now, unless it's on the table already.
    const onto = verb === 'discard' ? ms.findIndex((m) => m.suit && m.rank !== 'x' && /\bon\s*$/i.test(clause.slice(0, m.at))) : -1
    const ontoCard = onto >= 0 && ms.length > 1 ? ms[onto].suit! + ms[onto].rank : ''
    if (ontoCard && !played.includes(ontoCard)) {
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      const from = holder(ontoCard)
      if ((from && from !== turn) || !put(ontoCard)) return { cards: played, unread: clause }
      ms.splice(onto, 1)
    }
    // "the king wins. Declarer now ruffs a diamond": who still follows to the trick on the table ruffs the next one.
    const ruffer = /\bin dummy\b|\bon the table\b/i.test(clause) ? partner(declarer) : /\bin hand\b/i.test(clause) ? declarer : subject
    if (own === 'ruff' && trick.length && ms.length === 1 && ms[0].rank === 'x' && ms[0].suit === ledSuit() && ruffer && [...(held[ruffer] ?? [])].some((c) => c[0] === ledSuit()))
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
    // "ruffs a diamond" with no trick on the table: led from the hand to move, ruffed in the other.
    if (verb === 'ruff' && !trick.length && trump && ms.length === 1 && ms[0].rank === 'x' && ms[0].suit !== trump && sameSide(turn, declarer)) {
      if (!put(ms[0].suit + 'x') || !reach(partner(seatOfIndex(played.length - 1)), false) || !put(trump + 'x')) return { cards: played, unread: clause }
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      continue
    }
    // "a diamond ruffed in dummy", "dummy's third spade is ruffed": led from the hand to move, ruffed in the other.
    const ruffed = /\bruffed\b(?: in (?:dummy|hand|the closed hand))?\W*$/i.test(clause) && ms.length === 1 && ms[0].rank === 'x'
    if (ruffed && trump && ms[0].suit && ms[0].suit !== trump) {
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      const from = turn
      if (!sameSide(from, declarer) || !put(ms[0].suit + 'x') || !reach(partner(from), false) || !put(trump + 'x')) return { cards: played, unread: clause }
      while (trick.length) if (!filler()) return { cards: played, unread: clause }
      continue
    }
    // "On the third round of spades he discards…": the hand to move leads its top spade.
    const round = /\bon the (?:second|third|fourth|next) (?:round of )?(spade|heart|diamond|club)s?\b/i.exec(clause)
    const thrower = ms.length ? (SEATS.find((s) => held[s]?.has(`${ms[0].suit}${ms[0].rank}`)) ?? subject) : undefined
    if (verb === 'discard' && round && trick.some((p) => p.seat === thrower)) while (trick.length) if (!filler()) return { cards: played, unread: clause }
    if (verb === 'discard' && round && !trick.length && held[turn]) {
      const suit = SUITWORD[round[1].toLowerCase()]
      const top = [...held[turn]!].filter((c) => c[0] === suit).sort((a, z) => RANK_ORDER(a) - RANK_ORDER(z))[0]
      if (!top || !put(top)) return { cards: played, unread: clause }
    }

    // Play with no card named ("you run your winners"): nothing was put down for it.
    if (own && !ms.length && own !== 'holds' && !/^\W*(?:he|you)\s+(?:switch|lead|return)/i.test(clauses[at + 1] ?? '') && /\b(trumps?|spades?|hearts?|diamonds?|clubs?|suit|rounds?|winners?|tricks?)\b/i.test(clause)) doubt ??= clause
    /** "…playing the four and the knave": the next clause is just another card. */
    const more = new RegExp(String.raw`^\s*(?:the )?(?:${RANKS_RE})\b[^\w]*$`, 'i').test(clauses[at + 1] ?? '')
    for (const [i, m] of ms.entries()) {
      // The card's suit: named, else the suit led / last mentioned.
      let suit = m.suit ?? (verb === 'ruff' && i > 0 ? (trump ?? undefined) : (ledSuit() ?? lastSuit))
      if (!suit) return { cards: played, unread: clause }
      let rank = m.rank ?? 'x'
      // "a second trump to South's ace" with South on lead: the ace is what's led.
      if (verb === 'lead' && own && i === 0 && rank === 'x' && ms.length === 2 && !trick.length && ms[1].owner === turn) {
        ms[1].suit ??= suit
        lastSuit = suit
        continue
      }
      if (verb === 'ruff' && trump && trick.length && m.suit === undefined) suit = trump
      const card = suit + rank
      // Whose card: a known hand that holds it, else the words.
      const known = rank !== 'x' ? holder(card) : undefined
      // "your ace fells the king": whose king, only the hands can tell.
      if (/\bfells?\b/i.test(clause) && i > 0 && !known) return { cards: played, unread: clause }
      // The opening lead, already played from the board.
      const isLead = (!played.length && card === b.lead) || new RegExp(String.raw`^[^,.]{0,40}?\s+lead\b`, 'i').test(clause.slice(m.at).replace(/^(the\s+)?\w+ of \w+/, ''))
      if (!leadSkipped && played.length === 1 && (card === played[0] || isLead)) {
        leadSkipped = true
        continue
      }
      leadSkipped = true
      // "A club is returned": nobody named, so whoever won the trick leads.
      if (verb === 'lead' && own && i === 0 && trick.length && !known && !m.owner && !before(m.at) && !passive && !subject)
        while (trick.length) if (!filler()) return { cards: played, unread: clause }
      // Named again ("your queen under dummy's king"): already on the table.
      if (rank !== 'x' && !known && played.includes(card)) {
        fillers = fillers.filter((x) => played[x.index] !== card)
        continue
      }
      let seat = known ?? m.owner ?? (isLead && !trick.length ? turn : undefined) ?? (verb === 'discard' && (i > 0 || ontoCard) ? passive : undefined) ?? before(m.at) ?? passive ?? (i === 0 ? subject : undefined) ?? turn
      if (verb !== 'lead' || !own || m.at > 0) {
        const done = trick.some((p) => p.seat === seat)
        const follows = verb === 'play' || verb === 'follow' || verb === 'discard'
        // "continues with the queen, on which partner throws the four of hearts": on this trick, not one before.
        const listed = new RegExp(String.raw`^\s*(?:the )?(?:${RANKS_RE})\b`, 'i').test(clauses[at + 1] ?? '')
        const now = own === 'discard' && ms.length === 1 && !listed && trick.length > 0 && !done
        if (!now && follows && (leads > 1 || ms.length > 1 || more) && backfill(seat, card, true, verb === 'discard')) continue
        if ((done || !trick.length) && (rank !== 'x' || verb === 'discard') && backfill(seat, card, false, verb === 'discard')) continue
      }
      // The first card of a lead clause leads; later ones ("to dummy's ace") follow in the trick.
      const cashed = cashing && !own && i === 0 && sameSide(seat, declarer) === sameSide(lastLeader ?? seat, declarer)
      let leading = verb === 'lead' && i === 0 && (!m.owner || !trick.length) && (own !== null || seat === lastLeader || cashed)
      if (cashed && seat !== lastLeader) {
        // The next winner is in the other hand: a small card to it.
        while (trick.length) if (!filler()) return { cards: played, unread: clause }
        if (turn !== seat && (!put(suit + 'x') || !reach(seat, false))) return { cards: played, unread: clause }
        leading = false
      }
      // "South enters his hand with the queen of clubs": a small one to it from the other hand.
      if (leading && !trick.length && known && seat === partner(turn) && sameSide(seat, declarer) && /\benters\b/i.test(clause)) {
        if (!put(suit + 'x')) return { cards: played, unread: clause }
        leading = false
      }
      if (leading && !trick.length && seat !== turn && sameSide(seat, turn) && sameSide(seat, declarer)) seat = turn
      if (!reach(seat, leading)) return { cards: played, unread: clause }
      if (!trick.length) {
        lastLeader = turn
        leads++
      }
      if (!put(card)) return { cards: played, unread: clause }
      rank = ''
    }
    // "You win the ♦K lead": the winner's side plays its lowest winning card.
    if (own === 'win' && trick.length && subject && !sameSide(trickWinner(trick, trump), subject)) {
      const led = ledSuit()!
      const top = trick.filter((p) => p.card[0] === led).sort((a, z) => RANK_ORDER(a.card) - RANK_ORDER(z.card))[0]
      const toPlay = SEATS.filter((s) => !trick.some((p) => p.seat === s))
      const mates = toPlay.filter((s) => sameSide(s, subject) && held[s])
      for (const s of mates) {
        const over = [...held[s]!].filter((c) => c[0] === led && RANK_ORDER(c) < RANK_ORDER(top.card)).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
        if (!over) continue
        if (!reach(s, false) || !put(over)) return { cards: played, unread: clause }
        break
      }
    }
    // "which holds" / "is allowed to hold" / "your ace wins": the others played small.
    if ((verb === 'holds' || (own === 'win' && ms.length)) && trick.length) while (trick.length) if (!filler()) return { cards: played, unread: clause }
  }
  // The defender asked has played to this trick already: the question is what comes after it.
  if (hero !== declarer && trick.some((p) => p.seat === hero) && played.length > 1) while (trick.length) if (!filler()) break
  // The question is the defender's to answer: declarer and dummy, if still to play before them, play small.
  if (hero !== declarer && played.length > 1)
    while (trick.length && sameSide(turn, declarer) && !trick.some((p) => p.seat === hero)) {
      const led = ledSuit()
      if (held[turn] && !lowest(turn, led)) break
      if (!filler()) break
    }
  // "Declarer crosses to his hand and | Which card…": part of the story is missing.
  const cut = /\b(?:and|but|then|to|the|a|an|with|of|by|on|from|leads?|plays?)\s*$/i.exec(story.replace(/[^\w]+$/, ''))
  if (cut) doubt ??= '…' + story.trim().slice(-40)
  return { cards: played, unread: doubt }
}

/**
 * maskPlayed, keeping the cards the story names by rank alone ("on the ace of clubs West plays the eight").
 * Read without the solution, so a hidden hand's card it gives is always one the text names.
 */
export const maskHidden = (b: Board, played: string[]) => maskPlayed(b, played, readPlay(b))

/** The whole deal, when the question and the solution's diagram give it. */
export const fullDeal = (q: Board, solHands?: Board['hands'] | null) => {
  const deal = completeDeal(q, solHands)
  return deal && !deal.random.length ? deal.hands : undefined
}

/**
 * The question's position read from its text, checked against the deal: masked = what players see
 * with the question, real = the actual cards, kept with the solution (only when the whole deal is
 * known – from the question and the solution's diagram). undefined = nothing past the lead was read.
 */
export function autoPosition(q: Board, solHands?: Board['hands'] | null): { masked: string[]; real?: string[] } | undefined {
  if (!q.contract || !q.declarer || !q.text) return
  const cards = readPlay(q, fullDeal(q, solHands))
  if (cards.length < 2) return
  const deal = completeDeal({ ...q, played: cards }, solHands)
  if (!deal) return
  const ok = playablePrefix(deal, q.contract, q.declarer, cards)
  if (ok.length < 2) return
  const real = deal.random.length ? undefined : ok
  return { masked: maskHidden(q, real ?? cards.slice(0, ok.length)), real }
}
