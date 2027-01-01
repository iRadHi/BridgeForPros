import { expect, test } from 'vitest'
import puzzles from './ddPuzzles.json'
import { legalCards, replay, type Deal } from './play'

test('every puzzle: equal hands, no card twice, and its line is legal and reaches the goal', () => {
  expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length)
  for (const p of puzzles) {
    const hands = Object.values(p.hands)
    const cards = hands.flatMap((h) => h.flatMap((r, i) => [...r].map((x) => 'SHDC'[i] + x)))
    expect(new Set(cards).size, p.id).toBe(cards.length)
    expect(new Set(hands.map((h) => h.join('').length)).size, p.id).toBe(1)
    expect(p.line.length, p.id).toBe(cards.length)
    // East as "declarer": South leads, and declarerTricks are E-W's.
    const at = (n: number) => replay({ hands: p.hands, random: [], fromSolution: [] } as unknown as Deal, `1${p.trump ?? 'N'}`, 'E', p.line.slice(0, n))
    p.line.forEach((c, i) => expect(legalCards(at(i)), p.id).toContain(c))
    const end = at(p.line.length)
    expect(end.tricks.length - end.declarerTricks, p.id).toBe(p.goal)
  }
})
