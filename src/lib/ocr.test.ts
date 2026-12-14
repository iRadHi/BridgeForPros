import { describe, expect, it } from 'vitest'
import { readLead } from './ocr'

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
