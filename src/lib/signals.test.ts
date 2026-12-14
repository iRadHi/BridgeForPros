import { describe, expect, it } from 'vitest'
import { replay, type Deal } from './play'
import { readSignals, signalCard } from './signals'

// S declares 3NT; W leads. N is dummy.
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
const cardsOf = (st: ReturnType<typeof replay>, s: 'N' | 'E' | 'S' | 'W') => st.left[s]

describe('signalCard', () => {
  it('attitude: high with an honor in partner\'s suit, low without', () => {
    // W leads ♥J, dummy ♥4: E holds ♥Q962 – encourages with the 9.
    const st = replay(deal, '3N', 'S', ['HJ', 'H4'])
    expect(signalCard(st, 'S', '3N', cardsOf(st, 'E'), ['H2', 'H6', 'H9'])).toBe('H9')
    // W leads ♣6, dummy ♣3: E (♣82, no honor, NT) discourages with the 2.
    const st2 = replay(deal, '3N', 'S', ['C6', 'C3'])
    expect(signalCard(st2, 'S', '3N', cardsOf(st2, 'E'), ['C2', 'C8'])).toBe('C2')
  })

  it('count when declarer leads: high-low with even, low with odd', () => {
    // After ♥J lead won by dummy's A, dummy leads ♦5: E (♦973, odd) plays low.
    const st = replay(deal, '3N', 'S', ['HJ', 'HA', 'H2', 'H3', 'D5'])
    expect(st.turn).toBe('E')
    expect(signalCard(st, 'S', '3N', cardsOf(st, 'E'), ['D3', 'D7', 'D9'])).toBe('D3')
  })

  it('declarer side and the leader give no signal', () => {
    const st = replay(deal, '3N', 'S', ['HJ'])
    expect(signalCard(st, 'S', '3N', cardsOf(st, 'N'), ['H4', 'H8'])).toBe(null)
    expect(signalCard(replay(deal, '3N', 'S', []), 'S', '3N', deal.hands.W, ['S5', 'S6'])).toBe(null)
  })

  it('Italian discard: an odd card in the suit wanted, else a Lavinthal even', () => {
    const d: Deal = {
      ...deal,
      hands: {
        N: ['AKQJT98', 'A2', '32', '32'],
        E: ['', 'KQJ3', '8754', '87654'],
        S: ['7654', '654', 'AKQ', 'AK9'],
        W: ['32', 'T987', 'JT96', 'QJT'],
      },
    }
    // 4♠ by S: W leads ♣Q won by the A; on a spade E shows out. E (♥KQJ3) wants hearts: with a ♥3
    // free, it throws it.
    const st = replay(d, '4S', 'S', ['CQ', 'C2', 'C4', 'CA', 'S4', 'S2', 'SA'])
    expect(st.turn).toBe('E')
    expect(signalCard(st, 'S', '4S', st.left.E, ['H3', 'D4', 'C5'])).toBe('H3')
    // No odd heart among the free cards: an even diamond pointing to hearts. Led ♠ is trumps, so the
    // other two (non-trump) suits besides ♦ are ♥ and ♣: hearts is higher → a high even.
    expect(signalCard(st, 'S', '4S', st.left.E, ['D4', 'D8', 'C5'])).toBe('D8')
  })
})

describe('readSignals', () => {
  it('reads partner\'s attitude and declarer-side count', () => {
    // W leads ♥J, dummy ♥4, E ♥9 (high = encourage), S ♥K.
    const st = replay(deal, '3N', 'S', ['HJ', 'H4', 'H9', 'HK'])
    const clues = readSignals(st, 'S', '3N', 'W')
    expect(clues).toHaveLength(1)
    expect(clues[0].seat).toBe('E')
    expect(clues[0].ok(['JT93', 'Q962', '973', '82'].flatMap((h, i) => [...h].map((r) => 'SHDC'[i] + r)))).toBe(true)
    expect(clues[0].ok(['JT93', '9862', '973', 'Q2'].flatMap((h, i) => [...h].map((r) => 'SHDC'[i] + r)))).toBe(false)
  })

  it('never reads declarer\'s cards or its own', () => {
    const st = replay(deal, '3N', 'S', ['HJ', 'H4', 'H9', 'HK'])
    expect(readSignals(st, 'S', '3N', 'E')).toHaveLength(0)
    expect(readSignals(st, 'S', '3N', 'S').map((c) => c.seat)).toEqual(['E'])
  })
})
