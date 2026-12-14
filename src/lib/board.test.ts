import { describe, expect, it } from 'vitest'
import {
  boardProblems,
  contractFromAuction,
  emptyBoard,
  parseAuction,
  parseContract,
  parseHolding,
  parseLead,
  showAuction,
  showHolding,
} from './board'

describe('holdings', () => {
  it('accepts 10 or T, spaces, any order and case; empty or dash is a void', () => {
    expect(parseHolding('K J 10 9 5')).toBe('KJT95')
    expect(parseHolding('5kt9j')).toBe('KJT95')
    expect(parseHolding('')).toBe('')
    expect(parseHolding('—')).toBe('')
  })
  it('rejects unknown characters and repeated cards', () => {
    expect(parseHolding('KX')).toBeNull()
    expect(parseHolding('KK')).toBeNull()
  })
  it('shows 10 as 10', () => expect(showHolding('AT9')).toBe('A 10 9'))
})

describe('auction', () => {
  it('reads letters, symbols, Pass and doubles; keeps "1 NT" together', () => {
    expect(parseAuction('1♠ Pass 2D p 1 NT dbl XX all-pass')).toEqual({
      calls: ['1S', 'P', '2D', 'P', '1N', 'X', 'XX', 'P', 'P', 'P'],
      bad: null,
    })
  })
  it('reports the first unreadable call', () => expect(parseAuction('1S ? 2H').bad).toBe('?'))
  it('round-trips through the display form', () => {
    const calls = ['1S', 'P', '3N', 'X', 'P', 'P', 'P']
    expect(parseAuction(showAuction(calls)).calls).toEqual(calls)
  })
  it('finds contract and declarer: first of the side to name the strain', () => {
    // N 1♥, S 1NT, N 3NT → South declares 3NT.
    expect(contractFromAuction('N', ['1H', 'P', '1N', 'P', '3N', 'P', 'P', 'P'])).toEqual({ contract: '3N', declarer: 'S' })
    // E opens 1♠, W bids 4♠, S doubles → East declares 4♠X.
    expect(contractFromAuction('E', ['1S', 'P', '4S', 'X', 'P', 'P', 'P'])).toEqual({ contract: '4SX', declarer: 'E' })
  })
})

describe('contract and lead', () => {
  it('parses contracts', () => {
    expect(parseContract('4♠')).toBe('4S')
    expect(parseContract('3 NT')).toBe('3N')
    expect(parseContract('5sx')).toBe('5SX')
    expect(parseContract('')).toBe('')
    expect(parseContract('8S')).toBeNull()
  })
  it('parses leads', () => {
    expect(parseLead('♥Q')).toBe('HQ')
    expect(parseLead('s10')).toBe('ST')
    expect(parseLead('Q')).toBeNull()
    expect(parseLead('10h')).toBe('HT')
    expect(parseLead('QH')).toBe('HQ')
    expect(parseLead('Q♠')).toBe('SQ')
  })
})

describe('boardProblems', () => {
  it('flags hands without 13 cards and cards in two hands', () => {
    const b = emptyBoard()
    b.hands.N = ['AKQ', 'AKQ', 'AKQ', 'AKQJ']
    b.hands.S = ['A', '', '', '']
    const problems = boardProblems(b)
    expect(problems.some((p) => p.includes('1 קלפים'))).toBe(true)
    expect(problems.some((p) => p.includes('מופיע גם'))).toBe(true)
  })
  it('a correct board has no problems', () => {
    const b = emptyBoard()
    b.hands.N = ['73', 'K8', 'Q82', 'KJ6542']
    b.hands.S = ['AKQ6', 'A7', 'AJ965', 'Q8']
    expect(boardProblems(b)).toEqual([])
  })
  it("flags a lead that isn't in the leader's hand", () => {
    const b = emptyBoard()
    b.contract = '3N'
    b.declarer = 'S'
    b.lead = 'HQ'
    b.hands.S = ['AKQ6', 'AQ7', 'AJ96', 'Q8']
    expect(boardProblems(b).some((p) => p.includes('הובלה'))).toBe(true)
    b.hands.S = ['AKQ6', 'A87', 'AJ96', 'Q8']
    b.hands.W = ['J', 'KJ', 'KQT87', 'AKJT9']
    expect(boardProblems(b).some((p) => p.includes('הובלה'))).toBe(true)
    b.hands.W = ['J', 'QJ', 'KQT87', 'AKJT9']
    expect(boardProblems(b)).toEqual([])
  })
})
