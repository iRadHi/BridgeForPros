import { describe, expect, it } from 'vitest'
import { emptyBoard, type Board } from './board'
import fixtures from './__fixtures__/playText.json'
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

describe('autoPosition', () => {
  it('gives the real cards with the full deal and masks the hidden hands', () => {
    const f = boards.find((b) => b.key === '05/12_SET2_2')!
    const pos = autoPosition(f.board)
    expect(pos?.masked.slice(0, 3)).toEqual(['CK', 'C2', 'CA'])
    expect(pos?.real).toBeUndefined()
  })
})
