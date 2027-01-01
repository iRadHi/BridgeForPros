import { describe, expect, it } from 'vitest'
import { auctionOver, auctionResult, imps, isLegalCall, versusField } from './bidding'
import { botCall, readAuction } from './bidbot'

const a = (s: string) => s.split(' ').filter(Boolean)
describe('auction', () => {
  it('ends after three passes, or four from the start', () => {
    expect(auctionOver(a('P P P'))).toBe(false)
    expect(auctionOver(a('P P P P'))).toBe(true)
    expect(auctionOver(a('1S P P P'))).toBe(true)
    expect(auctionOver(a('P P P 1S P P'))).toBe(false)
    expect(auctionOver(a('P P P 1S P P P'))).toBe(true)
  })
  it('knows legal calls', () => {
    expect(isLegalCall(a('1S'), '1H')).toBe(false)
    expect(isLegalCall(a('1S'), '1N')).toBe(true)
    expect(isLegalCall(a('1S'), 'X')).toBe(true)
    expect(isLegalCall(a('1S P'), 'X')).toBe(false)
    expect(isLegalCall(a('1S P P'), 'X')).toBe(true)
    expect(isLegalCall(a('1S X'), 'XX')).toBe(true)
    expect(isLegalCall(a('1S X P'), 'XX')).toBe(false)
    expect(isLegalCall(a('1S X'), 'X')).toBe(false)
    expect(isLegalCall([], 'X')).toBe(false)
  })
  it('finds the contract', () => {
    expect(auctionResult('N', a('1S P 2S P 4S X P P P'))).toEqual({ contract: '4SX', declarer: 'N' })
    expect(auctionResult('N', a('P P P P'))).toEqual({ contract: '', declarer: null })
  })
})

describe('field scoring', () => {
  it('imps', () => expect([0, 10, 20, 50, -50, 420, 500, 4000, -9000].map(imps)).toEqual([0, 0, 1, 2, -2, 9, 11, 24, -24]))
  it('averages over every table', () =>
    expect(versusField(420, [['4S', 'N', 10, 420, 2], ['4S', 'N', 9, -50, 2]])).toEqual({ imps: 5, mp: 75, tables: 4 }))
})

// Hands are ♠ ♥ ♦ ♣ with '-' for a void.
const call = (hand: string, auction = '', dealer: 'N' | 'E' | 'S' | 'W' = 'N') =>
  botCall(hand.split(' ').map((h) => (h === '-' ? '' : h)), dealer, a(auction), 'none').call
describe('bot bidding', () => {
  it.each([
    ['AQ5 KJ4 KQ73 J52', '', '1N'],
    ['AKQ5 KJ4 KQ7 KJ2', '', '2C'],
    ['AQ KJ94 KQ73 AJ2', '', '2N'],
    ['AQ954 KJ4 K73 52', '', '1S'],
    ['AQ954 KJ754 K7 2', '', '1S'],
    ['A4 KJ4 KJ73 Q952', '', '1D'],
    ['KQJ954 74 873 52', '', '2S'],
    ['A4 KJ4 873 Q9542', '', 'P'],
    // responses to a major: Bergen, Jacoby, splinter, 2/1, 1NT 5–11
    ['K954 74 A873 J52', '1H P', '1S'],
    ['K95 Q72 9876 J52', '1H P', '2H'],
    ['K95 Q742 987 Q52', '1H P', '3C'],
    ['K95 Q742 A87 Q52', '1H P', '3D'],
    ['95 Q742 9876 852', '1H P', '3H'],
    ['A95 KQ42 A87 Q52', '1H P', '2N'],
    ['K95 Q742 9876 J5', '1H P', '3C'],
    ['K5 9742 9876 J52', '1H P', '3H'],
    ['K95 QJ42 A87 Q52', '1H P', '2N'],
    ['A952 KQ42 A872 5', '1H P', '4C'],
    ['K9 Q74 A873 J852', '1S P', '1N'],
    ['K9 A7 AJ8 QJ8542', '1S P', '2C'],
    ['95 742 876 J8542', '1S P', 'P'],
    // a passed hand: Drury
    ['K95 Q72 A876 Q52', 'P P 1H P', '2C'],
    // minors: inverted raises
    ['K9 A74 KJ873 852', '1D P', '2D'],
    ['9 874 KJ8732 Q52', '1D P', '3D'],
    // notrump: transfers to all suits, puppet, Texas
    ['K954 74 AQ73 J52', '1N P', '2C'],
    ['95 KJ742 876 J85', '1N P', '2D'],
    ['KJ742 95 876 J85', '1N P', '2H'],
    ['95 742 6 QJ98542', '1N P', '2S'],
    ['95 742 QJ98542 6', '1N P', '2N'],
    ['K95 Q7 A8732 K85', '1N P', '3C'],
    ['K95 K7 A873 J852', '1N P', '3C'],
    ['95 KJ7642 A7 J85', '1N P', '4D'],
    ['AQ5 KJ4 KQ73 J52', '1N P 2D P', '2H'],
    ['AQ53 KJ4 KQ7 J52', '1N P 2C P', '2S'],
    ['AQ5 KJ4 KQ73 J52', '1N P 2S P', '3C'],
    ['AQ532 KJ4 KQ7 52', '1N P 3C P', '3S'],
    ['AQ5 KJ4 KQ73 J52', '1N P 2D P 2H P 3N P', '4H'],
    // Ogust
    ['KQJ954 74 873 52', '2S P 2N P', '3D'],
    ['KQJ954 74 A73 52', '2S P 2N P', '3S'],
    ['KJ8754 74 873 52', '2S P 2N P', '3C'],
    // opener's rebid
    ['AQ954 KJ4 K73 52', '1S P 2S P', 'P'],
    ['AQ954 KJ4 K73 52', '1S P 3C P', '3S'],
    ['AQ954 KJ4 KQ3 52', '1S P 3D P', '4S'],
    // after Jacoby: 3♣ weak, a suit 15+, 3 of the major 15+ with clubs, 3NT six cards or 18–19
    ['AQ954 KJ4 Q873 2', '1S P 2N P', '3C'],
    ['AQ954 KJ4 KQ73 2', '1S P 2N P', '3D'],
    ['AQ954 KQ42 K73 A', '1S P 2N P', '3H'],
    ['AQ954 KJ4 2 KQ73', '1S P 2N P', '3S'],
    ['AQ9542 KJ4 K7 K3', '1S P 2N P', '3N'],
    ['AQ954 KJ4 AQ7 K3', '1S P 2N P', '3N'],
    ['KQ73 AQ954 KJ4 2', '1H P 2N P', '3S'],
    // responder: three of the major asks for shortness, a suit shows it, game is weak
    ['KJ73 A54 AQ9 J52', '1S P 2N P 3C P', '4S'],
    ['KJ73 AK4 AQ9 Q52', '1S P 2N P 3C P', '3S'],
    ['KJ73 AKQ4 A9852 -', '1S P 2N P 3D P', '3S'],
    ['KJ732 3 AKQ9 K52', '1S P 2N P 3C P', '3H'],
    // opener answers: the short suit, or 3NT without one; the cheapest control
    ['AQ954 KJ4 Q873 2', '1S P 2N P 3C P 3S P', '4C'],
    ['AQ954 KJ4 Q87 J2', '1S P 2N P 3C P 3S P', '3N'],
    ['2 AQ954 KJ4 Q873', '1H P 2N P 3C P 3H P', '3S'],
    ['AQ954 J84 KQ7 32', '1S P 2N P 3C P 3N P', '4D'],
    ['AQ954 KJ4 Q873 2', '1S P 2N P 3C P 4S P', 'P'],
    ['K4 KJ4 A73 Q9542', '1C P 1S P', '1N'],
    ['KJ74 A4 73 KJ954', '1C P 1S P', '2S'],
    // checkback, fourth suit
    ['KQ954 A4 A73 J42', '1C P 1S P 1N P', '2C'],
    ['K94 KJ4 A3 Q9542', '1C P 1S P 1N P 2C P', '2S'],
    ['K4 KQ954 A73 A42', '1C P 1H P 1S P', '2D'],
    // competing
    ['A954 KJ94 K73 52', '1S', 'P'],
    ['A954 KJ94 K732 5', '1C', 'X'],
    ['AQJ54 K94 732 85', '1C', '1S'],
    ['AQ5 KJ4 KQ73 J52', '1H', '1N'],
    ['8542 J94 732 854', '1C X P', '1S'],
    ['K942 74 A873 J52', '1D 1H', 'X'],
    ['K942 K754 A873 J', '1H 2C', '3C'],
    ['5 74 KQJ85 QJ954', '1S', '2N'],
    ['K94 KQJ85 73 A85', '1H P 1S 2C', 'X'],
    // Multi-Landy
    ['KQJ94 KJ842 7 52', '1N', '2C'],
    ['KQJ954 A84 73 52', '1N', '2D'],
    ['KQJ94 A4 7 98752', '1N', '2S'],
    ['KQ94 A4 7 KJ8752', '1N', 'X'],
  ])('%s after "%s" → %s', (h, auc, want) => expect(call(h, auc)).toBe(want))

  it('key cards 1430, the queen, and DOPI', () => {
    expect(call('K954 A4 K73 9652', '1S P 3D P 4N P', 'S')).toBe('5H')
    expect(call('KQ54 A4 K73 9652', '1S P 3D P 4N P', 'S')).toBe('5S')
    expect(call('K954 K4 K73 9652', '1S P 3D P 4N P', 'S')).toBe('5C')
    expect(call('Q954 K4 K73 9652', '1S P 3D P 4N P', 'S')).toBe('5D')
    expect(call('K954 K4 K73 9652', '1S P 3D P 4N 5H', 'S')).toBe('P')
    expect(call('Q954 K4 K73 9652', '1S P 3D P 4N 5H', 'S')).toBe('X')
  })

  it('reads the conventions as they were meant, and explains them', () => {
    const bergen = readAuction('N', a('1S P 3D'))
    expect(bergen.shown.S).toMatchObject({ min: 8, max: 11, len: [4, 0, 0, 0] })
    expect(bergen.trump[0]).toBe('S')
    const landy = readAuction('N', a('1N 2C'))
    expect(landy.shown.E.len).toEqual([4, 4, 0, 0])
    expect(readAuction('N', a('1S P 2C')).gf).toEqual([true, false])
    expect(botCall(['K95', 'Q742', 'A87', 'Q52'], 'S', a('1H P'), 'none').alert).toContain('ברגן')
  })
})
