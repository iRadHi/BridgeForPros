import { describe, expect, it } from 'vitest'
import { emptyBoard, handSize, type Board } from './board'
import { completeDeal, legalCards, replay, scoreResult, trickWinner, type Deal } from './play'

const board = (hands: Board['hands']): Board => ({ ...emptyBoard(), hands })

describe('completeDeal', () => {
  it('deals the missing hands from the cards left over', () => {
    const d = completeDeal(
      board({
        N: ['AKQJT98765432', '', '', ''],
        S: ['', 'AKQJT98765432', '', ''],
      }),
    )!
    expect(d.random).toEqual(['E', 'W'])
    expect(handSize(d.hands.E) + handSize(d.hands.W)).toBe(26)
    expect(d.hands.E[0] + d.hands.W[0] + d.hands.E[1] + d.hands.W[1]).toBe('')
  })
  it('refuses a board with a wrong hand', () => {
    expect(completeDeal(board({ N: ['AK', '', '', ''] }))).toBeNull()
    expect(completeDeal(board({}))).toBeNull()
  })
})

describe('play', () => {
  // Each seat holds one full suit: N spades, E hearts, S diamonds, W clubs.
  const deal: Deal = {
    random: [],
    hands: {
      N: ['AKQJT98765432', '', '', ''],
      E: ['', 'AKQJT98765432', '', ''],
      S: ['', '', 'AKQJT98765432', ''],
      W: ['', '', '', 'AKQJT98765432'],
    },
  }

  it('trump beats the suit led, else the highest of the suit led wins', () => {
    const t = [
      { seat: 'W' as const, card: 'C2' },
      { seat: 'N' as const, card: 'S2' },
      { seat: 'E' as const, card: 'HA' },
      { seat: 'S' as const, card: 'DA' },
    ]
    expect(trickWinner(t, 'S')).toBe('N')
    expect(trickWinner(t, null)).toBe('W')
  })

  it('lead is left of declarer, winner leads next, tricks counted for declarer', () => {
    // 4♠ by South: West leads.
    let st = replay(deal, '4S', 'S', [])
    expect(st.turn).toBe('W')
    st = replay(deal, '4S', 'S', ['CA', 'S2', 'H2', 'D2'])
    expect(st.tricks[0].winner).toBe('N')
    expect(st.turn).toBe('N')
    expect(st.declarerTricks).toBe(1)
    expect(st.left.N).toHaveLength(12)
  })

  it('must follow suit when able', () => {
    const d: Deal = {
      random: [],
      hands: {
        ...deal.hands,
        N: ['AKQJT9876543', '', '', '2'],
        W: ['2', '', '', 'AKQJT9876543'],
      },
    }
    const st = replay(d, '3N', 'S', ['CA'])
    expect(legalCards(st)).toEqual(['C2'])
  })
})

describe('scoreResult', () => {
  it.each([
    ['4S', 'none', 10, 0, 420],
    ['4S', 'ns', 11, 1, 650],
    ['3N', 'none', 9, 0, 400],
    ['2H', 'none', 8, 0, 110],
    ['1N', 'none', 7, 0, 90],
    ['6S', 'all', 12, 0, 1430],
    ['2SX', 'none', 8, 0, 470],
    ['4S', 'none', 8, -2, -100],
    ['4SX', 'none', 6, -4, -800],
    ['4SX', 'ns', 7, -3, -800],
    ['3NXX', 'all', 8, -1, -400],
  ] as const)('%s vul %s, %i tricks', (c, vul, tricks, diff, score) => {
    expect(scoreResult(c, 'S', vul, tricks)).toEqual({ diff, score })
  })
})
