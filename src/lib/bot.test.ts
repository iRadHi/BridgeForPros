import { describe, expect, it } from 'vitest'
import { auctionLimits, fitsLimits } from './auction'
import { chooseCard, playerOf, sampleDeals, secondHandLow, seenBy, tooClose, topOfSequence } from './bot'
import { replay, type Deal } from './play'
import { readPlays } from './plays'

// N: ♠AKQJ ♥AKQ ♦AKQ ♣AKQ – E/W/S filled so every seat has 13.
const deal: Deal = {
  hands: {
    N: ['AKQJ', 'AKQ', 'AKQ', 'AKQ'],
    E: ['T98', 'JT98', 'JT9', 'JT9'],
    S: ['765', '765', '8765', '876'],
    W: ['432', '432', '432', '5432'],
  },
  random: [],
  fromSolution: [],
}

describe('seenBy / playerOf', () => {
  it('declarer sees dummy, a defender sees it only after the lead', () => {
    const before = replay(deal, '3N', 'S', [])
    const after = replay(deal, '3N', 'S', ['S2'])
    expect(seenBy('S', 'S', before).sort()).toEqual(['N', 'S'])
    expect(seenBy('W', 'S', before)).toEqual(['W'])
    expect(seenBy('E', 'S', after).sort()).toEqual(['E', 'N'])
    expect(playerOf('N', 'S')).toBe('S')
    expect(playerOf('E', 'S')).toBe('E')
  })
})

describe('sampleDeals', () => {
  it('keeps what the player sees and deals only the unseen cards', () => {
    const st = replay(deal, '3N', 'S', ['S2'])
    let seed = 1
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const deals = sampleDeals(st, 'S', 'S', {}, 20, rnd)
    expect(deals.length).toBe(20)
    for (const d of deals) {
      expect(d.S).toEqual(st.left.S)
      expect(d.N).toEqual(st.left.N)
      expect(d.E.length).toBe(13)
      expect(d.W.length).toBe(12)
      expect([...d.E, ...d.W].sort()).toEqual([...st.left.E, ...st.left.W].sort())
    }
    // The unseen cards really are shuffled.
    expect(new Set(deals.map((d) => d.E.join())).size).toBeGreaterThan(1)
  })

  it('a seat that showed out of a suit gets none of it', () => {
    const d: Deal = {
      hands: {
        N: ['AKQJ', 'AKQ', 'AKQ', 'AKQ'],
        E: ['T98', 'JT98', 'JT987', '2'],
        S: ['765', '765', '65', '87653'],
        W: ['432', '432', '432', 'JT94'],
      },
      random: [],
      fromSolution: [],
    }
    // W leads ♣J, E follows ♣2; on ♣K E shows out.
    const st = replay(d, '3N', 'S', ['CJ', 'CA', 'C2', 'C3', 'CK', 'S8', 'C5', 'C4'])
    expect(st.turn).toBe('N')
    const deals = sampleDeals(st, 'S', 'S', {}, 15)
    expect(deals.length).toBe(15)
    for (const x of deals) expect(x.E.some((c) => c[0] === 'C')).toBe(false)
  })

  it('prefers deals that fit the auction', () => {
    // S opened 1NT (15–17 balanced): E, a defender, deals S's unseen cards to fit it.
    const d: Deal = {
      hands: {
        N: ['T98', 'JT98', 'JT9', 'JT9'],
        E: ['765', '765', '8765', '876'],
        S: ['AKQJ', 'AK', '432', 'K432'],
        W: ['432', 'Q432', 'AKQ', 'AQ5'],
      },
      random: [],
      fromSolution: [],
    }
    const limits = auctionLimits('S', ['1N', 'P', '3N', 'P', 'P', 'P'])
    const st = replay(d, '3N', 'S', ['H2'])
    const deals = sampleDeals(st, 'E', 'S', limits, 10)
    expect(deals.length).toBe(10)
    for (const x of deals) {
      const hand = [...'SHDC'].map((s) => x.S.filter((c) => c[0] === s).map((c) => c[1]).join(''))
      expect(fitsLimits(hand, limits.S!)).toBe(true)
    }
  })
})

describe('what the cards played say', () => {
  // 3NT by South. West leads the ♠3, dummy (North) plays the ♠5 and East wins with the ♠Q…
  const d: Deal = {
    hands: {
      N: ['T65', 'AK2', 'AK32', '432'],
      E: ['Q72', 'J987', 'QJT', 'KQ5'],
      S: ['A84', 'QT3', '9876', 'AJT'],
      W: ['KJ93', '654', '54', '9876'],
    },
    random: [],
    fromSolution: [],
  }
  const st = replay(d, '3N', 'S', ['S3', 'S5', 'SQ', 'S4'])
  const clues = readPlays(st, 'S', '3N', 'S')

  it('a defender who won with the queen has not the knave', () => {
    const east = clues.filter((c) => c.seat === 'E')
    expect(east.every((c) => c.ok(['SQ', 'S7', 'S2']))).toBe(true)
    expect(east.every((c) => c.ok(['SQ', 'SJ', 'S2']))).toBe(false)
  })

  it('says nothing about the reader or dummy', () => {
    expect(readPlays(st, 'S', '3N', 'E').some((c) => c.seat === 'E' || c.seat === 'N')).toBe(false)
  })

  it('likely deals are drawn more often, unlikely ones still come up', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const jackEast = (with_: typeof clues) => {
      let n = 0
      for (let i = 0; i < 20; i++) n += sampleDeals(st, 'S', 'S', {}, 40, rnd, 4000, with_).filter((x) => x.E.includes('SJ')).length
      return n / 800
    }
    const before = jackEast([])
    const after = jackEast(clues)
    expect(before).toBeGreaterThan(0.35)
    expect(after).toBeLessThan(before / 2)
    expect(after).toBeGreaterThan(0)
  })
})

describe('chooseCard', () => {
  it('first the card that reaches the goal on most deals, then most tricks', () => {
    // need 2: SA reaches it on 2 of 3, SK on 1 of 3 but more tricks in total.
    const results = [
      { SA: 2, SK: 1 },
      { SA: 2, SK: 4 },
      { SA: 1, SK: 1 },
    ]
    expect(chooseCard(results, ['SA', 'SK'], 2)).toBe('SA')
    expect(chooseCard(results, ['SA', 'SK'], 9)).toBe('SK')
  })

  it('with a trick weight, clearly more tricks beat a tiny edge at the goal', () => {
    // need 2: SA reaches it once, SK never – but SK takes 11 tricks more over the 13 deals.
    const results = [{ SA: 2, SK: 1 }, ...Array.from({ length: 12 }, () => ({ SA: 0, SK: 1 }))]
    expect(chooseCard(results, ['SA', 'SK'], 2)).toBe('SA')
    expect(chooseCard(results, ['SA', 'SK'], 2, 0.1)).toBe('SK')
  })

  it('the lowest of equal cards', () => {
    expect(chooseCard([{ S9: 3, S4: 3, H2: 1 }], ['S9', 'S4', 'H2'], 3)).toBe('S4')
  })
})

describe('topOfSequence', () => {
  it('leads the top of touching equal cards, played cards counting as touching', () => {
    const hand = ['SK', 'SQ', 'SJ', 'S5']
    expect(topOfSequence('SJ', hand, new Set(), () => true)).toBe('SK')
    expect(topOfSequence('S5', hand, new Set(), () => true)).toBe('S5')
    expect(topOfSequence('SJ', ['SK', 'SJ'], new Set(['SQ']), () => true)).toBe('SK')
    expect(topOfSequence('SJ', hand, new Set(), (c) => c !== 'SK')).toBe('SQ')
  })
})

describe('close choices', () => {
  // 05/12 SET 3 Q4: 3NT by South, ♥9 led to dummy's queen, then dummy's ♦Q. East (♦AJ53) should hold up.
  const d: Deal = {
    hands: {
      N: ['A9743', 'QT6', 'Q', 'AJT5'],
      E: ['K', 'J8732', 'AJ53', 'KQ8'],
      S: ['J5', 'AK5', 'KT8764', '73'],
      W: ['QT862', '94', '92', '9642'],
    },
    random: [],
    fromSolution: [],
  }
  const st = replay(d, '3N', 'S', ['H9', 'HQ', 'H2', 'H5', 'DQ'])
  const legal = ['DA', 'DJ', 'D5', 'D3']
  // 40 deals; need 5 (beat 3NT). The ace a little ahead, as the solver sees it.
  const deals = (aGoal: number, lowGoal: number) =>
    Array.from({ length: 40 }, (_, i) => ({ DA: i < aGoal ? 5 : 4, DJ: 3, D5: i < lowGoal ? 5 : 4, D3: i < lowGoal ? 5 : 4 }))

  it('second hand low: holds up the ace when ducking is nearly as good', () => {
    expect(secondHandLow(st, 'S', legal, deals(25, 22), 'DA', 5)).toBe('D3')
    expect(secondHandLow(st, 'S', legal, deals(25, 15), 'DA', 5)).toBeNull()
  })

  it('second hand low is only for a defender second to the trick', () => {
    const third = replay(d, '3N', 'S', ['H9', 'HQ'])
    expect(secondHandLow(third, 'S', ['HJ', 'H8', 'H7', 'H3', 'H2'], [{ HJ: 5, H2: 5 }], 'HJ', 5)).toBeNull()
  })

  it('deals more when the best card is only just ahead', () => {
    expect(tooClose(deals(25, 22), legal, 5)).toBe(true)
    expect(tooClose(deals(30, 15), ['DA', 'D5'], 5)).toBe(false)
  })
})
