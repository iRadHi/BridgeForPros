import { describe, expect, it } from 'vitest'
import { auctionFromGrid, pageReadings, readContractText, readLead, seatHands, seatLabels } from './ocr'

describe('readLead', () => {
  it('reads the lead in words', () => {
    expect(readLead('West leads the seven of spades against South’s three no trump')).toBe('S7')
    expect(readLead('You lead the king of hearts against South’s four spade contract')).toBe('HK')
    expect(readLead('West leads the spade deuce. Plan the play.')).toBe('S2')
    expect(readLead('With no very attractive lead, you try the knave of diamonds against South’s doubled contract')).toBe('DJ')
    expect(readLead('West starts with the ace of clubs')).toBe('CA')
    expect(readLead('West leads the ace and another spade against South’s three heart contract')).toBe('SA')
    expect(readLead('You lead the singleton knave of diamonds against South’s four heart contract')).toBe('DJ')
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

describe('pageReadings', () => {
  it('fixes letters read for digits, with the suit symbol stuck on or apart', () => {
    expect(pageReadings('OAS')).toContain('A5')
    expect(pageReadings('© AKS')).toContain('AK5')
    expect(pageReadings('® Ql0864')).toContain('QT864')
    expect(pageReadings('¢® AKJI93')).toContain('AKJ93')
  })

  it('gives nothing for text that is no holding', () => {
    expect(pageReadings('NORTH')).toEqual([])
  })
})

describe('seat labels', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
  const word = (t: string, x0: number, y0: number) => ({ t, ...box(x0, y0, x0 + 150, y0 + 35) })
  const line = (...words: ReturnType<typeof word>[]) => ({
    t: words.map((w) => w.t).join(' '),
    ...box(Math.min(...words.map((w) => w.x0)), words[0].y0, Math.max(...words.map((w) => w.x1)), words[0].y1),
    words,
  })
  const hand = (x0: number, y0: number) => ({ holdings: ['', '', '', ''], glyphs: [], box: box(x0, y0, x0 + 250, y0 + 190) })

  it('seats a hand by the label above it, even when North was not read', () => {
    // Only SOUTH's hand was read; by position alone the top hand would be North.
    const labels = seatLabels([line(word('NORTH', 625, 180)), line(word('| ', 0, 480), word('SOUTH', 625, 485))])
    const south = hand(588, 535)
    expect(seatHands([south], null, labels)).toEqual({ S: south })
  })

  it('reads "WEST  EAST" on one line, and not an auction header', () => {
    expect(seatLabels([line(word('WEST', 100, 300), word('EAST', 900, 300))]).map((l) => l.seat)).toEqual(['W', 'E'])
    expect(seatLabels([line(word('SOUTH', 100, 800), word('WEST', 400, 800), word('NORTH', 700, 800), word('EAST', 1000, 800))])).toEqual([])
  })

  it('seats hands without a label by position', () => {
    const labels = seatLabels([line(word('NORTH', 625, 180))])
    const north = hand(588, 230)
    const south = hand(588, 550)
    expect(seatHands([north, south], null, labels)).toEqual({ N: north, S: south })
  })
})
