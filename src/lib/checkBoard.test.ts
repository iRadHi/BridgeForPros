import { describe, expect, it } from 'vitest'
import withSolution from './__fixtures__/playText1912.json'
import longer from './__fixtures__/playTextFull.json'
import { emptyBoard, type Board } from './board'
import { auctionProblem, checkBoard, withoutOtherExample } from './checkBoard'
import { autoPosition, missingCard } from './playText'

type Fixture = (typeof withSolution)[number]
const boardOf = (f: Fixture, played?: string) =>
  ({
    ...emptyBoard(),
    text: f.text,
    contract: f.contract,
    declarer: f.declarer,
    lead: f.lead,
    hands: f.hands,
    ...(played ? { played: played.split(' ') } : {}),
  }) as Board
const byKey = (key: string) => withSolution.find((f) => f.key === key)!
const sol = (f: Fixture) => f.solHands as Board['hands'] | null

describe('checkBoard', () => {
  it.each(withSolution.map((f) => [f.key, f] as const))('opens %s as read from its text', (_, f) => {
    const b = boardOf(f)
    const pos = autoPosition(b, sol(f))
    expect(checkBoard({ ...b, played: pos?.masked }, sol(f))).toEqual([])
  })

  // One was locked by a card the text gives after "on which", read into the trick before it.
  it.each(longer.filter((f) => f.key.startsWith('26/12b')).map((f) => [f.key, f as Fixture] as const))('opens %s', (_, f) => {
    const b = boardOf(f)
    expect(checkBoard({ ...b, played: autoPosition(b, sol(f))?.masked }, sol(f))).toEqual([])
  })

  // The wrong positions these boards were first given.
  it.each([
    ['SET1_4', 'H2 H6 H3 Hx'],
    ['SET1_5', 'HJ H3 H8 Hx H9 HK HQ Hx'],
    ['SET1_6', 'S7 S6 Sx S3'],
    ['SET2_4', 'S2 S5 SA Sx SJ Sx C2 S9'],
    ['SET2_6', 'CJ C3 Cx CA SA S2 S5 Sx'],
    ['SET2_8', 'H3 H4 Hx HA Cx C8 CK Cx'],
    ['SET3_2', 'S2 S5 Sx SJ Cx C9 CJ Cx CK H2'],
    ['SET3_3', 'DA D5 D4 Dx C3 CA C5 Cx SK S2 SA Sx'],
  ])('closes %s with a wrong position', (key, played) => {
    const f = byKey(key)
    expect(checkBoard(boardOf(f, played), sol(f))).not.toEqual([])
  })

  it('closes a board that starts at the lead when the text tells more', () => {
    const f = byKey('SET1_8')
    expect(checkBoard(boardOf(f), sol(f))).not.toEqual([])
  })

  it.each([
    ['26/12_SET1_7', 'SQ'],
    ['26/12_SET1_8', 'C8'],
    ['26/12_SET2_2', 'DT'],
    ['26/12_SET2_3', 'H2'],
  ])('closes %s when a card the text names (%s) is hidden', (key, card) => {
    const f = longer.find((x) => x.key === key)! as Fixture
    expect(checkBoard(boardOf(f, f.played), sol(f))).toEqual([])
    expect(checkBoard(boardOf(f, f.played.replace(card, card[0] + 'x')), sol(f))).not.toEqual([])
  })

  it('names a card of the text that nobody played', () => {
    const cards = ['CA', 'C8', 'C5', 'C2']
    const text = 'On the ace of clubs West plays the eight and East the two. What now? The king is bare.'
    expect(missingCard(text, cards)).toBeUndefined()
    expect(missingCard(text, ['CA', 'C7', 'C5', 'C2'])).toBe('the eight')
  })

  it('trusts a position set by a person, but not the wrong seat to play', () => {
    const f = byKey('SET1_4')
    const odd = { ...boardOf(f, 'H2 H6 HK Hx'), text: 'West does something the reader cannot follow with four rounds of trumps. What now?' }
    expect(checkBoard(odd, sol(f))).not.toEqual([])
    expect(checkBoard(odd, sol(f), true)).toEqual([])
    expect(checkBoard({ ...odd, played: ['H2', 'H6', 'H3', 'Hx'] }, sol(f), true)).not.toEqual([])
  })
})

describe('withoutOtherExample', () => {
  const hands = (n: string, s: string) => ({ N: n.split('.'), S: s.split('.') })
  const q = { ...emptyBoard(), hands: hands('73.K865.KQ83.K72', 'AK5.AQJ72.A.JT64') } as Board
  const other = { ...emptyBoard(), hands: hands('54.K9832.AJ87.A3', 'A87.AQT64.K65.75') } as Board
  it("drops a second example's hands, but not a wrong solution's", () => {
    expect(withoutOtherExample(q, { ...other, auction: ['1H', 'P', 'P', 'P'] }).hands).toEqual({})
    expect(withoutOtherExample(q, other).hands).toEqual(other.hands)
    expect(withoutOtherExample(q, { ...q, auction: ['1H', 'P', 'P', 'P'] }).hands).toEqual(q.hands)
  })
})

describe('auctionProblem', () => {
  const a = (auction: string, contract: string, declarer = 'S') =>
    auctionProblem({ ...emptyBoard(), dealer: 'S', auction: auction.split(' '), contract, declarer: declarer as 'S' })
  it('accepts legal auctions', () => {
    expect(a('1S P 2N P 6S P P P', '6S')).toBeNull()
    expect(a('3S 4H 4S P P 5C X 5H 5S X P P P', '5SX')).toBeNull()
  })
  it('finds what is wrong', () => {
    expect(a('1S ? 2N P P P', '2N', 'N')).toMatch('?')
    expect(a('2D P 1S P P P', '1S')).toMatch('נמוכה')
    expect(a('1S P 2S P P', '2S')).toMatch('Pass')
    expect(a('1S P X P P P', '1SX')).toMatch('כפל')
    expect(a('1S P 2S P P P', '4S')).toMatch('לחוזה')
  })
})
