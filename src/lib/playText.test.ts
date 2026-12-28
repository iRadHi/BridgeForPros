import { describe, expect, it } from 'vitest'
import { emptyBoard, type Board } from './board'
import fixtures from './__fixtures__/playText.json'
import withSolution from './__fixtures__/playText1912.json'
import longer from './__fixtures__/playTextFull.json'
import type { Seat } from './board'
import { seatsOfPlay } from './play'
import { autoPosition, readPlay } from './playText'

/** The 56 questions whose play was written out by hand (05/12–28/11 homework). */
const boards = fixtures.map((f) => ({
  ...f,
  board: { ...emptyBoard(), text: f.text, contract: f.contract, declarer: f.declarer, lead: f.lead, hands: f.hands } as Board,
}))
/** A card read agrees with the one written by hand: the same, or a small card of the same suit. */
/**
 * Boards where the hand-written play is a guess the text does not settle: the dummy's queen dropped
 * unseen (05/12 1_7), a garbled "dummy's oven" (05/12 2_2), the text and deal disagreeing on a spot
 * card (05/12 2_3, 28/11 2_7), or which equal card wins (12/12 3_6, 28/11 3_1).
 */
const AMBIGUOUS = new Set(['05/12_SET1_7', '05/12_SET2_2', '05/12_SET2_3', '12/12_SET3_6', '28/11_SET2_7', '28/11_SET3_1'])
const agrees = (got: string, want: string) => got === want || (got[0] === want[0] && (got[1] === 'x' || want[1] === 'x'))

describe('readPlay on the questions written out by hand', () => {
  const results = boards.map((b) => {
    const got = readPlay(b.board)
    let n = 0
    while (n < got.length && n < b.played.length && agrees(got[n], b.played[n])) n++
    return { key: b.key, got, want: b.played, n }
  })

  it('never reads a card the text contradicts', () => {
    const wrong = results.filter((r) => !AMBIGUOUS.has(r.key) && r.n < r.got.length && r.n < r.want.length)
    expect(wrong.map((r) => `${r.key}: got ${r.got.join(' ')} | want ${r.want.join(' ')}`)).toEqual([])
  })

  it('reads most of the play', () => {
    const read = results.reduce((s, r) => s + Math.min(r.n, r.want.length), 0)
    const all = results.reduce((s, r) => s + r.want.length, 0)
    const full = results.filter((r) => r.n >= r.want.length).length
    console.log(`cards read ${read}/${all}, boards complete ${full}/${results.length}`)
    console.log(results.filter((r) => r.n < r.want.length).map((r) => `${r.key} ${r.n}/${r.want.length}: ${r.got.join(' ')}`).join('\n'))
    expect(read / all).toBeGreaterThan(0.5)
  })
})

/**
 * Three longer stories (a ruff in dummy, a second round of trumps, a trick the question finishes), and
 * the 19/12 homework, with the solution's hands: every card and the seat that must decide. Two cards the
 * text leaves open are the reader's choice: which of dummy's equal ♠KQ wins (SET2_3), dummy's discard (SET3_1).
 */
describe('autoPosition with the solution hands', () => {
  it.each([...longer, ...withSolution].map((f) => [f.key, f] as const))('%s', (_, f) => {
    const q = { ...emptyBoard(), text: f.text, contract: f.contract, declarer: f.declarer, lead: f.lead, hands: f.hands } as Board
    const pos = autoPosition(q, f.solHands as Board['hands'] | null)
    const cards = pos?.real ?? pos?.masked ?? readPlay(q)
    expect(cards.join(' ')).toBe(f.played)
    // One more card: whoever plays it is to move.
    const seats = seatsOfPlay(f.contract, f.declarer as Seat, [...cards, 'Sx'])
    expect(seats[seats.length - 1]).toBe(f.turn)
  })

  it('stops at the question when the OCR reads "you" as "vou"', () => {
    const f = withSolution.find((x) => x.key === 'SET2_4')!
    const q = { ...emptyBoard(), text: f.text.replace('do you plan', 'do vou plan'), contract: f.contract, declarer: f.declarer, lead: f.lead, hands: f.hands } as Board
    expect(autoPosition(q, f.solHands as Board['hands'])?.real?.join(' ')).toBe(f.played)
  })
})

describe('autoPosition', () => {
  it('keeps hidden cards the text names by rank alone (26/12 SET 1 question 8)', () => {
    const q = {
      ...emptyBoard(),
      text: 'West leads the king of hearts against your spade slam and you win with dummy’s ace. East discards hearts on the second and third round of trumps. On the ace of clubs West plays the eight and East the two. How should you continue?',
      contract: '6S',
      declarer: 'S',
      lead: 'HK',
      hands: { N: ['A943', 'A7', 'A9652', '75'], S: ['KQJ82', '4', '83', 'AKQT4'] },
    } as Board
    expect(autoPosition(q)?.masked.slice(-4)).toEqual(['CA', 'C8', 'C5', 'C2'])
  })

  it('gives the real cards with the full deal and masks the hidden hands', () => {
    const f = boards.find((b) => b.key === '05/12_SET2_2')!
    const pos = autoPosition(f.board)
    expect(pos?.masked.slice(0, 3)).toEqual(['CK', 'C2', 'CA'])
    expect(pos?.real).toBeUndefined()
  })
})
