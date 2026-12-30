import { describe, expect, it } from 'vitest'
import { closeEnough } from './bot'
import { conventionalLead, isNewSuitLead, readLeads } from './leads'
import { replay, type Deal } from './play'

const suit = (ranks: string, s = 'S') => [...ranks].map((r) => s + r)

describe('conventionalLead', () => {
  it.each([
    ['7', 'S7'], // singleton
    ['93', 'S9'], // top of a doubleton
    ['AK74', 'SA'], // A from AK
    ['KQ74', 'SK'], // top of touching honors
    ['QJ5', 'SQ'],
    ['JT82', 'SJ'],
    ['T984', 'ST'],
    ['AQJ5', 'SQ'], // interior sequences
    ['KJT6', 'SJ'],
    ['AJT3', 'SJ'],
    ['KT94', 'ST'],
    ['QT93', 'ST'],
    ['K8642', 'S4'], // fourth best from an honor
    ['AQ752', 'S5'],
    ['Q74', 'S4'], // three to an honor: the lowest
    ['8642', 'S6'], // no honor: second best
    ['852', 'S5'],
  ])('%s → %s', (h, want) => expect(conventionalLead(suit(h))).toBe(want))

  it.each([
    ['KQ74', 'S4'], // two touching honors, four cards: fourth best
    ['KQ753', 'S5'], // five cards: fourth best
    ['QJ84', 'S4'],
    ['JT74', 'S4'], // the card: J promises JT9, JT8 or AJT
    ['JT84', 'SJ'],
    ['T974', 'ST'],
    ['972', 'S9'], // top of nothing
    ['KQJ4', 'SK'], // a three-card sequence still leads the top
    ['KQT4', 'SK'], // a broken sequence too
    ['KQ7', 'SK'], // three cards: the top
    ['AK74', 'S4'], // A promises AKQ or AKJ
    ['AKJ4', 'SA'],
  ])('against NT: %s → %s', (h, want) => expect(conventionalLead(suit(h), true)).toBe(want))
})

// S declares 3NT; W leads.
const deal: Deal = {
  hands: {
    N: ['K72', 'A84', 'KQ65', 'J93'],
    E: ['JT93', 'Q962', '973', '82'],
    S: ['AQ4', 'K3', 'AJ4', 'AQT54'],
    W: ['865', 'JT75', 'T82', 'K76'],
  },
  random: [],
  fromSolution: [],
}
const dealt = (hand: string[]) => hand.flatMap((h, i) => [...h].map((r) => 'SHDC'[i] + r))

it('a new suit later in the play goes by attitude', () => {
  expect(conventionalLead(suit('K8642'), false, true)).toBe('S2')
  expect(conventionalLead(suit('8642'), false, true)).toBe('S8')
})

describe('readLeads', () => {
  it('a lead says what the leader holds in the suit', () => {
    // W leads ♥J against 3NT: from a sequence like ♥JT9x.
    const st = replay(deal, '3N', 'S', ['HJ'])
    const clues = readLeads(st, 'S', '3N', 'S')
    expect(clues).toHaveLength(1)
    expect(clues[0].seat).toBe('W')
    expect(clues[0].ok(dealt(['865', 'JT95', 'T82', 'K76']))).toBe(true)
    // Not from ♥JT75 (fourth best: the 5) or ♥J752 (the 2).
    expect(clues[0].ok(dealt(deal.hands.W))).toBe(false)
    expect(clues[0].ok(dealt(['865', 'J752', 'T82', 'K76']))).toBe(false)
  })

  it('reads only the first lead of a suit by the defence, and not your own', () => {
    const st = replay(deal, '3N', 'S', ['HJ', 'H4', 'H2', 'HK'])
    expect(readLeads(st, 'S', '3N', 'W')).toHaveLength(0)
    expect(isNewSuitLead(st, 'S', 'H')).toBe(false)
    expect(isNewSuitLead(st, 'S', 'S')).toBe(true)
  })
})

describe('closeEnough', () => {
  it('allows the conventional card only when it costs (almost) nothing', () => {
    const r = Array.from({ length: 40 }, (_, i) => ({ S5: 5, S2: i < 38 ? 5 : 4, SA: i < 30 ? 5 : 3 }))
    expect(closeEnough(r, 'S2', 'S5', 5)).toBe(true)
    expect(closeEnough(r, 'SA', 'S5', 5)).toBe(false)
  })
})
