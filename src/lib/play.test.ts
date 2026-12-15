import { describe, expect, it } from 'vitest'
import { auctionLimits, fitsLimits } from './auction'
import { emptyBoard, handSize, type Board } from './board'
import {
  completeDeal,
  legalCards,
  maskPlayed,
  playText,
  withPlayText,
  questionSide,
  replay,
  scoreResult,
  seatsOfPlay,
  startOf,
  trickWinner,
  type Deal,
} from './play'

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

describe('completeDeal with the solution', () => {
  const N = ['AKQJ', 'AKQ', 'AKQ', 'AKQ']
  const S = ['T987', 'JT9', 'JT9', 'JT9']
  const E = ['6543', '876', '876', '876']
  const W = ['2', '5432', '5432', '5432']
  it('takes the hidden hands from the solution when it agrees with the question', () => {
    const d = completeDeal(board({ N, S }), { N, S, E, W })!
    expect(d.fromSolution).toEqual(['E', 'W'])
    expect(d.hands.E).toEqual(E)
  })
  it('three hands known: the fourth is what is left', () => {
    const d = completeDeal(board({ N, S }), { E })!
    expect(d.hands.W).toEqual(W)
  })
  it('places hidden hands shown without a compass by their place in the diagram', () => {
    // Question shows N and W; the solution's diagram has E (upper) and S (lower), read as N and W.
    const d = completeDeal(board({ N, W }), { N: E, W: S })!
    expect(d.byPlace).toBe(true)
    expect(d.hands.E).toEqual(E)
    expect(d.hands.S).toEqual(S)
  })
  it('ignores a solution that disagrees with the question', () => {
    const d = completeDeal(board({ N, S }), { N: S, S: N, E, W })!
    expect(d.fromSolution).toEqual([])
    expect(d.random).toEqual(['E', 'W'])
  })
  it('random fill keeps cards a hidden seat already played', () => {
    // 3NT by South: West leads ♥5, North ♥A, East ♥8, South ♥9; North leads ♠A, East ♠3.
    const b = {
      ...board({ N, S }),
      contract: '3N',
      declarer: 'S' as const,
      played: ['H5', 'HA', 'H8', 'H9', 'SA', 'S3'],
    }
    expect(seatsOfPlay('3N', 'S', b.played)).toEqual(['W', 'N', 'E', 'S', 'N', 'E'])
    for (let i = 0; i < 20; i++) {
      const d = completeDeal(b)!
      expect(d.hands.W[1]).toContain('5')
      expect(d.hands.E[1]).toContain('8')
      expect(d.hands.E[0]).toContain('3')
      expect(startOf(b, d, '3N', 'S')).toEqual(b.played)
    }
  })
})

describe('the opening lead', () => {
  // 05/12 SET 1 Q1: 3NT by South, only North and East shown, West leads ♥Q.
  const b: Board = {
    ...board({ E: ['J873', 'K82', 'K4', 'J954'], N: ['A4', '74', 'AQJ865', 'K72'] }),
    contract: '3N',
    declarer: 'S',
    lead: 'HQ',
  }
  it('a random deal gives the lead card to the leader (left of declarer)', () => {
    for (let i = 0; i < 50; i++) {
      const d = completeDeal(b)!
      expect(d.hands.W[1]).toContain('Q')
      expect(startOf(b, d, '3N', 'S')).toEqual(['HQ'])
    }
  })
  it("the random hands fit the auction: South's 1NT opening is 15-17 balanced", () => {
    const withAuction: Board = { ...b, dealer: 'S', auction: ['1N', 'P', '3N', 'P', 'P', 'P'] }
    for (let i = 0; i < 20; i++) {
      const d = completeDeal(withAuction)!
      expect(d.fitsAuction).toBe(true)
      expect(fitsLimits(d.hands.S, auctionLimits('S', withAuction.auction).S!)).toBe(true)
      expect(d.hands.W[1]).toContain('Q')
    }
  })
  it('falls back to a plain random deal when no hand can fit the auction', () => {
    // North shown with every honour but a few: South cannot have the 15-17 its 1NT promises.
    const impossible: Board = {
      ...board({ N: ['AKQJ', 'AKQJ', 'AKQ', 'AK'], E: ['5432', '5432', '543', '32'] }),
      contract: '3N',
      declarer: 'S',
      dealer: 'S',
      auction: ['1N', 'P', '3N', 'P', 'P', 'P'],
    }
    const d = completeDeal(impossible)!
    expect(d.fitsAuction).toBe(false)
    expect(handSize(d.hands.S)).toBe(13)
  })
})

describe('play', () => {
  // Each seat holds one full suit: N spades, E hearts, S diamonds, W clubs.
  const deal: Deal = {
    random: [],
    fromSolution: [],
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
      fromSolution: [],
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

describe('startOf', () => {
  const deal: Deal = {
    random: [],
    fromSolution: [],
    hands: {
      N: ['AKQJT98765432', '', '', ''],
      E: ['', 'AKQJT98765432', '', ''],
      S: ['', '', 'AKQJT98765432', ''],
      W: ['', '', '', 'AKQJT98765432'],
    },
  }
  const b = { ...emptyBoard(), contract: '4S', declarer: 'S' as const }
  it('starts after the lead, or after the played cards, cut at the first card that cannot be played', () => {
    expect(startOf({ ...b, lead: 'CA' }, deal, '4S', 'S')).toEqual(['CA'])
    expect(startOf({ ...b, lead: 'HA' }, deal, '4S', 'S')).toEqual([])
    expect(startOf({ ...b, lead: 'CA', played: ['CK', 'S2', 'H2', 'HA'] }, deal, '4S', 'S')).toEqual(['CK', 'S2', 'H2'])
  })
})

describe('the position players see before the solution', () => {
  const N = ['AKQJ', 'AKQ', 'AKQ', 'AKQ']
  const S = ['T987', 'JT9', 'JT9', 'JT9']
  // Real hidden hands: E ['65432','87','876','876'], W ['','65432','5432','5432'] (no spades).
  // 3NT by South. W leads ♥5 (the book's lead), N ♥A, E ♥8, S ♥9. N leads ♠A, E ♠3, S ♠7, W discards ♦2.
  const real = ['H5', 'HA', 'H8', 'H9', 'SA', 'S3', 'S7', 'D2']
  const b: Board = { ...board({ N, S }), contract: '3N', declarer: 'S', lead: 'H5', text: '' }

  it("hides hidden hands' small cards, keeps the lead, named cards and trick winners", () => {
    expect(maskPlayed(b, real)).toEqual(['H5', 'HA', 'Hx', 'H9', 'SA', 'Sx', 'S7', 'Dx'])
    expect(maskPlayed({ ...b, text: 'East follows with the ♥ 8.' }, real)[2]).toBe('H8')
    // East wins the trick with ♥K: shown.
    expect(maskPlayed({ ...b, hands: { N: ['AKQJ', 'AQ2', 'AKQ', 'AKQ'], S } }, ['H5', 'H2', 'HK'])).toEqual([
      'H5',
      'H2',
      'HK',
    ])
  })

  it('a random deal plays the masked position: small cards, and the void kept', () => {
    const pub = { ...b, played: maskPlayed(b, real) }
    for (let i = 0; i < 30; i++) {
      const d = completeDeal(pub)!
      const start = startOf(pub, d, '3N', 'S')
      expect(start).toHaveLength(8)
      // West showed out of spades: no spades left.
      expect(replay(d, '3N', 'S', start).left.W.some((c) => c[0] === 'S')).toBe(false)
      // Same tricks as the real play.
      expect(seatsOfPlay('3N', 'S', start)).toEqual(seatsOfPlay('3N', 'S', real))
    }
  })

  it('the real cards are used only with the real deal', () => {
    const pub = { ...b, played: maskPlayed(b, real) }
    const realDeal = completeDeal(pub, { E: ['65432', '87', '876', '876'], W: ['', '65432', '5432', '5432'] })!
    expect(startOf(pub, realDeal, '3N', 'S', real)).toEqual(real)
    const randomDeal = completeDeal(pub)!
    expect(startOf(pub, randomDeal, '3N', 'S', real)).not.toContain('H8')
  })
})

describe('the play as an answer', () => {
  it('reads which side the question puts you on', () => {
    expect(questionSide("Your partner leads the queen of hearts against South's contract of three no trumps.")).toBe('defence')
    expect(questionSide('West leads the queen of hearts against your five club contract. How do you plan the play?')).toBe(
      'declarer',
    )
  })
  it('writes the result and every trick with its winner', () => {
    const text = playText(
      '3N',
      'S',
      [
        {
          cards: [
            { seat: 'W', card: 'HQ' },
            { seat: 'N', card: 'H4' },
            { seat: 'E', card: 'HT' },
            { seat: 'S', card: 'HA' },
          ],
          winner: 'S',
        },
      ],
      9,
    )
    expect(text).toContain('3NT של דרום – בוצע בדיוק')
    expect(text).toContain('1. מערב ♥Q, צפון ♥4, מזרח ♥10, דרום ♥A – זוכה דרום')
  })
  it('replaces an earlier play in the answer and keeps the player’s own words', () => {
    const play = (n: number) =>
      `שיחקתי את הבורד: 3NT של דרום – בוצע בדיוק (${n} לקיחות לכרוז).\nמהלך המשחק:\n1. מערב ♥Q, צפון ♥4, מזרח ♥10, דרום ♥A – זוכה דרום`
    expect(withPlayText('', play(9))).toBe(play(9))
    const once = withPlayText('I duck the first heart.', play(9))
    const twice = withPlayText(once, play(8))
    expect(twice).toBe(`I duck the first heart.\n\n${play(8)}`)
    expect(withPlayText(`${play(9)}\n\nThen I cash the clubs.`, play(10))).toBe(`Then I cash the clubs.\n\n${play(10)}`)
  })
})

describe('maskPlayed: cards named in words', () => {
  it('keeps "the queen of spades" unmasked', () => {
    const b = {
      ...emptyBoard(),
      contract: '4H',
      declarer: 'S' as const,
      lead: 'SK',
      text: 'West leads the king, ace and queen of spades. Then the queen of spades again.',
      hands: { N: ['J4', 'QJT93', 'K54', 'K72'], S: ['976', 'A85', 'AQ3', 'AJ53'] },
    }
    expect(maskPlayed(b, ['SK', 'S4', 'S3', 'S6', 'SA', 'SJ', 'S5', 'S7', 'SQ', 'H9', 'S8', 'S9'])).toEqual(
      ['SK', 'S4', 'Sx', 'S6', 'SA', 'SJ', 'Sx', 'S7', 'SQ', 'H9', 'Sx', 'S9'],
    )
  })
})
