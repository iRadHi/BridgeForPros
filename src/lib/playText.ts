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
  // Contracts and bids aren't cards: "South's four heart contract", "three no trumps", "a small slam".
  t = t.replace(/\b(one|two|three|four|five|six|seven)\s+(no[- ]?trumps?|spades?|hearts?|diamonds?|clubs?)\b/gi, 'a contract')
  t = t.replace(/\b(small|grand) slam\b/gi, 'slam')
  // "the queen, king and ace" (no suit) → "the queen, the king and the ace".
  t = t.replace(new RegExp(String.raw`\bthe ((?:${RANKS_RE})(?:\s*,\s*(?:${RANKS_RE}))*\s*,?\s+and\s+(?:${RANKS_RE}))\b(?! of)`, 'gi'), (_, ranks: string) =>
    ranks.split(/\s*,\s*|\s+and\s+/).map((r) => 'the ' + r).join(', '),
  )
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
  return t
}

/** Seat words → seats, for this deal (you = hero). */
function seatWord(w: string, hero: Seat | null, declarer: Seat, last: Seat | null): Seat | undefined {
  const s = w.toLowerCase().replace(/'s$/, '')
  if (/^(north|south|east|west)$/.test(s)) return s[0].toUpperCase() as Seat
  if (s === 'dummy' || s === 'the table' || s === 'table') return partner(declarer)
  if (s === 'declarer' || s === 'the declarer') return declarer
  if (s === 'you' || s === 'your') return hero ?? undefined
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
  if (/\bdiscard|\bthrow|\bthrew|\bshows? out|\blet go|\bspare\b/i.test(c)) return 'discard'
  if (/\b(holds?|allowed to hold)\b/i.test(c) && !/\b(hold|holds) (the )?(ace|king|queen)/i.test(c)) return 'holds'
  if (/\bwins?\b|\bwon\b|\bwinning\b|\bcaptur|\btakes?\b|\btaken\b/i.test(c)) return 'win'
  if (/\blow from (both hands|dummy|the table|hand)|\bplay(s|ing)? low\b|\bduck/i.test(c)) return 'low'
  if (/\bfollow/i.test(c)) return 'follow'
  if (/\bis (now )?played\b(?! (?:from|by|in|on)\b)|\blead|\bled\b|\bswitch|\breturn|\bcontinue|\bexit|\bcash|\bplays? off|\btries|\btry\b|\bruns?\b|\bcrosses|\benters|\bfinesse|\btest/i.test(c)) return 'lead'
  if (/\bplay|\bproduc|\bdrops?\b|\bcalls? for|\b(go|goes|went|going) up|\bcover|\bovertake|\bfells?\b/i.test(c)) return 'play'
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
  const small = new RegExp(String.raw`\b(?:a|another|a second|a further|a small|a low|small|low)\s+(?:small\s+|low\s+)?(${SUITS_RE}|trump)\b(?!\s+(?:suit|contract|slam|game|leads?|ruffs?|switch|stopper|losers?|finesse|tricks?|trick))`, 'gi') // prettier-ignore
  for (const m of c.matchAll(small))
    out.push({ rank: 'x', suit: m[1].toLowerCase() === 'trump' ? (ctx.trump ?? undefined) : SUITWORD[m[1].toLowerCase()], at: m.index! })
  return out.sort((a, z) => a.at - z.at)
}

/** Who "you" are: the defender whose hand the question shows, the leader if "you lead", else declarer. */
function heroOf(b: Board, declarer: Seat, text: string): Seat {
  const lho = nextSeat(declarer)
  const shownDef = [lho, partner(lho)].filter((s) => b.hands[s])
  if (shownDef.length === 1) return shownDef[0]
  if (/\byour (opening )?lead\b|\byou (make a .*?|try the|)\s*(opening )?lead|\byou lead\b/i.test(text)) return lho
  if (/\byour partner('s)? lead/i.test(text)) return partner(lho)
  return declarer
}

/** The cards played, as the text tells it (from the opening lead). [] = nothing usable. */
export function readPlay(b: Board): string[] {
  if (!b.contract || !b.declarer || !b.text) return []
  const declarer = b.declarer
  const trump = trumpOf(b.contract)
  const hero = heroOf(b, declarer, b.text)
  const held: Partial<Record<Seat, Set<string>>> = {}
  for (const s of SEATS) if (b.hands[s]) held[s] = new Set(cardsOf(b.hands[s]!))
  const holder = (card: string) => SEATS.find((s) => held[s]?.has(card))

  const played: string[] = []
  let trick: PlayedCard[] = []
  let turn = nextSeat(declarer)
  let lastSuit: string | undefined
  let last: Seat | null = null

  /** Small cards put in for seats the text skipped, in this sentence: a card named later may belong there. */
  let fillers: { index: number; seat: Seat; trickStart: number }[] = []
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
   * "The declarer cashes the ace and king of clubs, your partner playing the two and five": a card for
   * a seat that got a small card in an earlier trick of this sentence goes there, if no trick changes hands.
   */
  const backfill = (seat: Seat, card: string): boolean => {
    const f = fillers.find((x) => x.seat === seat && x.trickStart < trickStart && played[x.index][0] === card[0])
    if (!f) return false
    const h = held[seat]
    if (h && !h.has(card)) return false
    const cards = played.slice(f.trickStart, f.trickStart + 4)
    const seats = [...Array(4)].reduce<Seat[]>((a, _, i) => [...a, i ? nextSeat(a[i - 1]) : seatOfIndex(f.trickStart)], [])
    const before = trickWinner(cards.map((c, i) => ({ seat: seats[i], card: c })), trump)
    const after = trickWinner(cards.map((c, i) => ({ seat: seats[i], card: i === f.index - f.trickStart ? card : c })), trump)
    if (before !== after) return false
    if (h) {
      h.add(played[f.index])
      h.delete(card)
    }
    played[f.index] = card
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
    if (h && ![...h].some((c) => c[0] === led)) return false
    fillers.push({ index: played.length, seat: turn, trickStart })
    return put(led + 'x')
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

  // The opening lead the coach checked comes first; the text's own mention of it is skipped.
  if (b.lead && b.lead.length === 2 && b.lead[1] !== 'x') {
    if (!held[turn] || held[turn]!.has(b.lead)) put(b.lead)
  }
  let leadSkipped = !played.length

  // The narrative ends where the question starts.
  const story = normalize(b.text).split(/\?|\b(?:how (?:do|should|would|will) you|what (?:now|next|do|is|should|card)|which card|plan the (?:play|defence))\b/i)[0]
  const clauses = story.split(/(?<=[.;:!])\s+|,\s+|\s+(?:and then|then|and|but|when|while|after which)\s+/i)
  let prevVerb: Verb | null = null
  /** Who made the last lead: a clause going on from a lead leads again only for that seat. */
  let lastLeader: Seat | null = null
  let prevSubject: Seat | undefined

  const sentences = story.split(/(?<=[.;!])\s+/)
  let sentenceAt = 0
  for (const clause of clauses) {
    // A new sentence: small cards put in before it stay put.
    const sIdx = sentences.findIndex((x) => x.includes(clause))
    if (sIdx > sentenceAt) {
      sentenceAt = sIdx
      fillers = []
    }
    // A clause with no verb goes on with the last one ("…the ace of clubs, then the two").
    const own = verbOf(clause)
    const verb: Verb | null = own ?? prevVerb
    if (verb === 'stop') break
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
      if (!led || !reach(seat, false) || !held[seat]) return played
      const top = trick.filter((p) => p.card[0] === led).sort((a, z) => RANK_ORDER(a.card) - RANK_ORDER(z.card))[0]
      const over = [...held[seat]!].filter((c) => c[0] === led && RANK_ORDER(c) < RANK_ORDER(top.card)).sort((a, z) => RANK_ORDER(z) - RANK_ORDER(a))[0]
      if (!over || !put(over)) return played
      continue
    }

    if (verb === 'low' && !ms.length) {
      // "you play low from dummy", "playing low from both hands".
      const seats = /both hands/i.test(clause) ? 2 : 1
      for (let i = 0; i < seats; i++) {
        if (!trick.length) return played
        if (!filler()) return played
      }
      continue
    }
    if (verb === 'follow' && !ms.length) {
      // "both opponents follow", "East following suit".
      if (/\bboth\b|\ball\b/i.test(clause)) {
        while (trick.length) if (!filler()) return played
      } else if (subject) {
        if (!reach(subject, false) || !filler()) return played
      }
      continue
    }
    if (verb === 'discard' && !ms.length) return played
    if (verb === 'ruff' && !ms.length) {
      // "which declarer ruffs", "South ruffs".
      if (!trump || !trick.length) return played
      const who = subject ?? turn
      if (!reach(who, false)) return played
      if (!put(trump + 'x')) return played
      continue
    }

    for (const [i, m] of ms.entries()) {
      // The card's suit: named, else the suit led / last mentioned.
      let suit = m.suit ?? (verb === 'ruff' && i > 0 ? (trump ?? undefined) : (ledSuit() ?? lastSuit))
      if (!suit) return played
      let rank = m.rank ?? 'x'
      if (verb === 'ruff' && trump && trick.length && m.suit === undefined) suit = trump
      const card = suit + rank
      // Whose card: a known hand that holds it, else the words.
      const known = rank !== 'x' ? holder(card) : undefined
      // The opening lead, already played from the board.
      const isLead = (!played.length && card === b.lead) || new RegExp(String.raw`^[^,.]{0,40}?\s+lead\b`, 'i').test(clause.slice(m.at).replace(/^(the\s+)?\w+ of \w+/, ''))
      if (!leadSkipped && played.length === 1 && (card === played[0] || isLead)) {
        leadSkipped = true
        continue
      }
      leadSkipped = true
      let seat = known ?? m.owner ?? (isLead && !trick.length ? turn : undefined) ?? before(m.at) ?? passive ?? (i === 0 ? subject : undefined) ?? turn
      if (rank !== 'x' && backfill(seat, card)) continue
      // The first card of a lead clause leads; later ones ("to dummy's ace") follow in the trick.
      const leading = verb === 'lead' && i === 0 && !m.owner && (own !== null || seat === lastLeader)
      if (leading && !trick.length && seat !== turn && sameSide(seat, turn) && sameSide(seat, declarer)) seat = turn
      if (!reach(seat, leading)) return played
      if (!trick.length) lastLeader = turn
      if (!put(card)) return played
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
        if (!reach(s, false) || !put(over)) return played
        break
      }
    }
    // "which holds" / "is allowed to hold" / "your ace wins": the others played small.
    if ((verb === 'holds' || (own === 'win' && ms.length)) && trick.length) while (trick.length) if (!filler()) return played
  }
  return played
}

/**
 * The question's position read from its text, checked against the deal: masked = what players see
 * with the question, real = the actual cards, kept with the solution (only when the whole deal is
 * known – from the question and the solution's diagram). undefined = nothing past the lead was read.
 */
export function autoPosition(q: Board, solHands?: Board['hands'] | null): { masked: string[]; real?: string[] } | undefined {
  if (!q.contract || !q.declarer || !q.text) return
  const cards = readPlay(q)
  if (cards.length < 2) return
  const deal = completeDeal({ ...q, played: cards }, solHands)
  if (!deal) return
  const ok = playablePrefix(deal, q.contract, q.declarer, cards)
  if (ok.length < 2) return
  const real = deal.random.length ? undefined : ok
  return { masked: maskPlayed(q, real ?? cards.slice(0, ok.length)), real }
}
