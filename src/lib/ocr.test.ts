import { describe, expect, it } from 'vitest'
import { auctionFromGrid, readContractText, readLead } from './ocr'

describe('readLead', () => {
  it('reads the lead in words', () => {
    expect(readLead('West leads the seven of spades against South’s three no trump')).toBe('S7')
    expect(readLead('You lead the king of hearts against South’s four spade contract')).toBe('HK')
    expect(readLead('With no very attractive lead, you try the knave of diamonds against South’s doubled contract')).toBe('DJ')
    expect(readLead('West starts with the ace of clubs')).toBe('CA')
    expect(readLead('You start with the ♥9, partner following with the ♥2')).toBe('H9')
  })

  it('reads the lead with symbols', () => {
    expect(readLead('West leads the ♣10. You win with the ♣A')).toBe('CT')
    expect(readLead('You win the ♦K lead and play a trump to the ace')).toBe('DK')
    expect(readLead('You lead the ♣4 and the ♣Q wins the trick')).toBe('C4')
  })

  it('reads a lead printed beside the diagram', () => {
    expect(readLead('♠Q led')).toBe('SQ')
    expect(readLead('♣10 led')).toBe('CT')
    expect(readLead('Opening lead: ♥J')).toBe('HJ')
  })

  it('takes the first lead mentioned, not later play', () => {
    expect(readLead('West leads the king of clubs and you win with dummy’s ace. You lead the ♠2 to your ace.')).toBe('CK')
  })

  it('finds nothing when no card is led', () => {
    expect(readLead('A spade lead from South is won by dummy’s knave. How do you defend?')).toBe('')
    expect(readLead('You lead a trump to your ace.')).toBe('')
  })
})

describe('readLead – more phrasings', () => {
  it('reads the suit before the rank', () => {
    expect(readLead('West leads the diamond four. (1) Plan the play.')).toBe('D4')
    expect(readLead('West leads the heart three. Plan the play.')).toBe('H3')
    expect(readLead('West leads the diamond queen. South wins the diamond ace')).toBe('DQ')
  })

  it('reads "lead of the …" before later play', () => {
    expect(
      readLead("Your partner's lead of the king of diamonds is ducked. South leads the four of hearts on which West plays the five"),
    ).toBe('DK')
  })
})

describe('readContractText', () => {
  it('reads a slam', () => {
    expect(readContractText('Against South’s boldly bid spade slam you lead the king of clubs.')).toEqual({ contract: '6S', declarer: 'S' })
    expect(readContractText('You lead against a grand slam in hearts.')).toEqual({ contract: '7H', declarer: null })
  })

  it('still reads a contract in words', () => {
    expect(readContractText('You lead the two of spades against South’s three no trump contract.')).toEqual({ contract: '3N', declarer: 'S' })
  })
})

describe('auctionFromGrid', () => {
  it('finds the dealer after dashes, with a double in the auction', () => {
    // East deals: 2♥, Double, Pass, 3♥ …
    const grid = [
      ['-', '-', '-', '2H'],
      ['X', 'P', '3H', 'P'],
      ['3S', 'P', '4S', 'END'],
    ]
    expect(auctionFromGrid(['S', 'W', 'N', 'E'], grid, null)).toEqual({
      dealer: 'E',
      calls: ['2H', 'X', 'P', '3H', 'P', '3S', 'P', '4S', 'P', 'P', 'P'],
    })
  })

  it('takes dashes before the first call as seats not dealt to, when passes are written', () => {
    const grid = [
      ['-', '-', '1H', 'P'],
      ['1S', 'P', '3S', 'P'],
      ['6S', 'P', 'P', 'P'],
    ]
    expect(auctionFromGrid(['S', 'W', 'N', 'E'], grid, null)).toEqual({
      dealer: 'N',
      calls: ['1H', 'P', '1S', 'P', '3S', 'P', '6S', 'P', 'P', 'P'],
    })
  })

  it('keeps dashes as passes when passes are dashes', () => {
    // West deals: 1NT — — 3♥ / — 4♥ All pass
    const grid = [
      ['1N', '-', '-', '3H'],
      ['-', '4H', 'END', null],
    ]
    expect(auctionFromGrid(['W', 'N', 'E', 'S'], grid, null)).toEqual({
      dealer: 'W',
      calls: ['1N', 'P', 'P', '3H', 'P', '4H', 'P', 'P', 'P'],
    })
  })

  it('fills the silent seats of a South/North table', () => {
    const grid = [
      ['1N', '2C'],
      ['2S', '3D'],
      ['3N', '-'],
    ]
    expect(auctionFromGrid(['S', 'N'], grid, null)?.calls).toEqual(['1N', 'P', '2C', 'P', '2S', 'P', '3D', 'P', '3N', 'P', 'P', 'P'])
  })
})
