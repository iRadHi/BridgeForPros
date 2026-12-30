import { describe, expect, it } from 'vitest'
import { SEATS } from './board'
import { fillDeal } from './matches'
import { cardsOf } from './play'

describe('fillDeal', () => {
  it('keeps known hands and the cards unknown hands played', () => {
    const S = ['AKQ', 'JT9', '876', '5432']
    const d = fillDeal({ S }, ['W', 'N', 'E', 'S'], ['H2', 'HA', 'H3', 'H9'])
    expect(d.S).toBe(S)
    expect([cardsOf(d.W).includes('H2'), cardsOf(d.N).includes('HA'), cardsOf(d.E).includes('H3')]).toEqual([true, true, true])
    expect(new Set(SEATS.flatMap((s) => cardsOf(d[s]))).size).toBe(52)
    expect(SEATS.map((s) => cardsOf(d[s]).length)).toEqual([13, 13, 13, 13])
  })
})
