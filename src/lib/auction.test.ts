import { describe, expect, it } from 'vitest'
import { auctionLimits, fitsLimits, hcpOf } from './auction'

describe('auctionLimits', () => {
  it('1NT opening: 15-17 balanced; a first-seat pass: no opening hand', () => {
    const l = auctionLimits('S', ['1N', 'P', '3N', 'P', 'P', 'P'])
    expect(l.S!.hcp).toEqual([15, 17])
    expect(l.S!.balanced).toBe(true)
    expect(l.N!.hcp).toEqual([10, 15])
    // West passed after an opening: nothing to read.
    expect(l.W).toBeUndefined()
  })
  it('suit openings, responses, raises and overcalls', () => {
    // W 1♥, N 1♠, E 2♥, S 3♠
    const l = auctionLimits('W', ['1H', '1S', '2H', '3S', 'P', 'P', 'P'])
    expect(l.W!.hcp).toEqual([10, 21])
    expect(l.W!.min[1]).toBe(5)
    expect(l.N!.min[0]).toBe(5)
    expect(l.N!.hcp).toEqual([7, 17])
    expect(l.E!.min[1]).toBe(3)
    expect(l.S!.min[0]).toBe(3)
  })
  it("skips responder's conventional bids after 1NT and cue-bids", () => {
    const stayman = auctionLimits('N', ['1N', 'P', '2C', 'P', '2H', 'P', '4H', 'P', 'P', 'P'])
    expect(stayman.S).toBeUndefined()
    const cue = auctionLimits('N', ['1H', '2H', 'P', 'P', 'P'])
    expect(cue.E).toBeUndefined()
  })
  it("opener's 4♠ after partner's raise doesn't show six spades", () => {
    expect(auctionLimits('S', ['1S', 'P', '3S', 'P', '4S', 'P', 'P', 'P']).S!.min[0]).toBe(5)
  })
  it('after a suit is agreed, new suits (cue-bids, slam tries) say nothing', () => {
    // S 1♥, N 1♠, S 3♦, N 3♥ (agreed), S 3♠, N 4♠, S 5♣, N 6♥
    const l = auctionLimits('S', ['1H', 'P', '1S', 'P', '3D', 'P', '3H', 'P', '3S', 'P', '4S', 'P', '5C', 'P', '6H', 'P', 'P', 'P'])
    expect(l.S!.min).toEqual([0, 5, 4, 0])
  })
  it("opener completing a transfer after 1NT shows nothing", () => {
    const l = auctionLimits('S', ['1N', 'P', '2D', 'P', '2H', 'P', '3H', 'P', '4H', 'P', 'P', 'P'])
    expect(l.S!.min[1]).toBe(2)
  })
  it('preempts: weak, long suit', () => {
    const l = auctionLimits('E', ['3D', 'P', 'P', 'P'])
    expect(l.E!.hcp).toEqual([5, 11])
    expect(l.E!.min[2]).toBe(7)
  })
})

describe('fitsLimits', () => {
  const nt = auctionLimits('S', ['1N', 'P', 'P', 'P']).S!
  it('a 16-count 4-3-3-3 fits 1NT; a 7-count or a void does not', () => {
    expect(hcpOf(['AK32', 'KQ4', 'A73', '642'])).toBe(16)
    expect(fitsLimits(['AK32', 'KQ4', 'A73', '642'], nt)).toBe(true)
    expect(fitsLimits(['K9852', 'T965', '', 'Q863'], nt)).toBe(false)
    expect(fitsLimits(['AKQ32', 'KQ4', '', 'A7642'], nt)).toBe(false)
  })
})
