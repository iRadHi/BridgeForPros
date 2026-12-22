/**
 * A bridge question as data (prepares "play the board"): the hands shown, dealer, vulnerability,
 * auction, contract, lead and the question text. Stored in questions.board (jsonb).
 *
 * Cards: ranks "AKQJT98765432" (T = 10). A hand is 4 holdings in suit order ♠♥♦♣; '' = void.
 * Calls: '1S' '3N' 'P' 'X' 'XX' (strains C D H S N).
 */
export type Seat = 'N' | 'E' | 'S' | 'W'
export type Vul = 'none' | 'ns' | 'ew' | 'all'

export interface Board {
  hands: Partial<Record<Seat, string[]>>
  dealer: Seat | null
  vul: Vul | null
  /** Calls in order, starting with the dealer. */
  auction: string[]
  /** e.g. '4S', '3N', '5SX'; '' = unknown. */
  contract: string
  declarer: Seat | null
  /** Opening lead, e.g. 'HQ'; '' = none given. */
  lead: string
  text: string
  /**
   * Cards already played in the question, in order from the opening lead ('SK', 'SA', …).
   * The coach sets it on the play table; play starts from there. Missing = start at the lead.
   */
  played?: string[]
  /**
   * What checkBoard found when the board was last saved. Not empty = players can't play it yet;
   * missing = saved before boards were checked (playable).
   */
  issues?: string[]
  /** 'ocr' = read from the image, 'player' = fixed by a player; both not yet checked by the coach. */
  source: 'ocr' | 'manual' | 'player'
}

export const SEATS: Seat[] = ['N', 'E', 'S', 'W']
export const SUITS = ['♠', '♥', '♦', '♣'] as const
export const RANKS = 'AKQJT98765432'
export const seatName: Record<Seat, string> = { N: 'צפון', E: 'מזרח', S: 'דרום', W: 'מערב' }
export const vulName: Record<Vul, string> = { none: 'אף אחד', ns: 'צפון-דרום', ew: 'מזרח-מערב', all: 'כולם' }

export const emptyBoard = (): Board => ({
  hands: {},
  dealer: null,
  vul: null,
  auction: [],
  contract: '',
  declarer: null,
  lead: '',
  text: '',
  source: 'manual',
})

const strainSymbol: Record<string, string> = { C: '♣', D: '♦', H: '♥', S: '♠', N: 'NT' }
const symbolStrain: Record<string, string> = { '♣': 'C', '♦': 'D', '♥': 'H', '♠': 'S' }

/** Holding as typed by a person → canonical ('10' → 'T', sorted, upper-case). null = not valid. */
export function parseHolding(s: string): string | null {
  const t = s.toUpperCase().replace(/10/g, 'T').replace(/[\s,.]/g, '')
  if (t === '' || t === '-' || t === '—') return ''
  if (!/^[AKQJT2-9]+$/.test(t)) return null
  const cards = [...t].sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b))
  if (new Set(cards).size !== cards.length) return null
  return cards.join('')
}

/** Holding for display: 'T' as '10', void as '—'. */
export const showHolding = (h: string) => (h ? [...h].map((c) => (c === 'T' ? '10' : c)).join(' ') : '—')

export const handSize = (hand: string[]) => hand.join('').length

/** One call typed by a person ('1♠', '1s', '3NT', 'pass', '—', 'dbl') → canonical. null = not valid. */
export function parseCall(s: string): string | null {
  const t = s.trim().toUpperCase().replace(/\s+/g, '')
  if (/^(P|PASS|-|—|–)$/.test(t)) return 'P'
  if (/^(X|DBL|D)$/.test(t)) return 'X'
  if (/^(XX|RDBL|REDBL|R)$/.test(t)) return 'XX'
  const m = /^([1-7])(NT|N|C|D|H|S|♣|♦|♥|♠)$/.exec(t)
  if (!m) return null
  return m[1] + (m[2].startsWith('N') ? 'N' : (symbolStrain[m[2]] ?? m[2]))
}

/** Auction typed as one line ("1♠ P 2♦ P ..."). Returns calls, or the first bad token. */
export function parseAuction(s: string): { calls: string[]; bad: string | null } {
  const calls: string[] = []
  // Keep "1 NT" / "2 ♠" together.
  const tokens = s.replace(/([1-7])\s+(NT|N|[CDHS♣♦♥♠])/gi, '$1$2').split(/[\s,]+/).filter(Boolean)
  for (const tok of tokens) {
    if (/^all-?pass$/i.test(tok)) {
      calls.push('P', 'P', 'P')
      continue
    }
    const c = parseCall(tok)
    if (!c) return { calls, bad: tok }
    calls.push(c)
  }
  return { calls, bad: null }
}

export const showCall = (c: string) =>
  c === 'P' ? 'Pass' : c === 'X' ? 'Dbl' : c === 'XX' ? 'Rdbl' : c[0] + strainSymbol[c[1]]

export const showAuction = (calls: string[]) => calls.map(showCall).join(' ')

/** Contract typed by a person ('4♠', '3NT', '5SX') → canonical. '' allowed. null = not valid. */
export function parseContract(s: string): string | null {
  const t = s.trim().toUpperCase().replace(/\s+/g, '')
  if (!t) return ''
  const m = /^([1-7])(NT|N|C|D|H|S|♣|♦|♥|♠)(XX|X)?$/.exec(t)
  if (!m) return null
  return m[1] + (m[2].startsWith('N') ? 'N' : (symbolStrain[m[2]] ?? m[2])) + (m[3] ?? '')
}

export const showContract = (c: string) => (c ? c[0] + strainSymbol[c[1]] + c.slice(2) : '')

/** Lead typed by a person ('♥Q', 'HQ', 'h10', 'QH', '10H') → canonical 'HQ'. '' allowed. null = not valid. */
export function parseLead(s: string): string | null {
  const t = s.trim().toUpperCase().replace(/\s+/g, '').replace(/10/g, 'T')
  if (!t) return ''
  const m = /^([CDHS♣♦♥♠])([AKQJT2-9])$/.exec(t)
  if (m) return (symbolStrain[m[1]] ?? m[1]) + m[2]
  const r = /^([AKQJT2-9])([CDHS♣♦♥♠])$/.exec(t)
  return r ? (symbolStrain[r[2]] ?? r[2]) + r[1] : null
}

export const showLead = (l: string) => (l ? strainSymbol[l[0]] + (l[1] === 'T' ? '10' : l[1]) : '')

/** Seat of the next player clockwise. */
export const nextSeat = (s: Seat): Seat => SEATS[(SEATS.indexOf(s) + 1) % 4]

/** Declarer from an auction: first player of the final contract's side to name its strain. */
export function contractFromAuction(dealer: Seat, calls: string[]): { contract: string; declarer: Seat } | null {
  let last = -1
  let dbl = ''
  calls.forEach((c, i) => {
    if (/^[1-7]/.test(c)) {
      last = i
      dbl = ''
    } else if (c === 'X' || c === 'XX') dbl = c
  })
  if (last < 0) return null
  const seatAt = (i: number) => SEATS[(SEATS.indexOf(dealer) + i) % 4]
  const strain = calls[last][1]
  const side = last % 2
  const first = calls.findIndex((c, i) => i % 2 === side && /^[1-7]/.test(c) && c[1] === strain)
  return { contract: calls[last] + dbl, declarer: seatAt(first) }
}

/** Problems a person should fix before the board is usable. */
export function boardProblems(b: Board): string[] {
  const out: string[] = []
  const seen = new Map<string, Seat>()
  for (const seat of SEATS) {
    const hand = b.hands[seat]
    if (!hand) continue
    const n = handSize(hand)
    if (n !== 13) out.push(`ביד של ${seatName[seat]} יש ${n} קלפים (צריך 13)`)
    hand.forEach((h, i) => {
      for (const r of h) {
        const card = SUITS[i] + r
        const other = seen.get(card)
        if (other) out.push(`${showHolding(r)}${SUITS[i]} מופיע גם אצל ${seatName[other]} וגם אצל ${seatName[seat]}`)
        else seen.set(card, seat)
      }
    })
  }
  // The opening lead is made by the player left of declarer: it must be in that hand, not another.
  if (b.lead && b.declarer) {
    const leader = nextSeat(b.declarer)
    const holder = seen.get(SUITS['SHDC'.indexOf(b.lead[0])] + b.lead[1])
    const lead = `הובלה ${showLead(b.lead)}`
    if (holder && holder !== leader)
      out.push(`${lead}: הקלף ביד של ${seatName[holder]}, אבל מוביל ${seatName[leader]} (משמאל לכרוז)`)
    else if (!holder && b.hands[leader])
      out.push(`${lead}: הקלף לא ביד של ${seatName[leader]}, שמוביל (משמאל לכרוז)`)
  }
  if (!Object.keys(b.hands).length) out.push('לא הוזנה אף יד')
  return out
}
