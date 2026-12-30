// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { bidIssues, parseBiddingFile, parseLiteral } from './bidTraining'

const file = (hand: string, extra = '') => `<script>const LEVELS = ["1"];
const DEFAULT_HANDS = [ { id: "h1", title: "יד 1", meta: "Both Vul · Dealer North · Matchpoints", // note
  hand: ${hand}, auctionHeader: ["West","North","East","South"],
  auctionRows: [["—","Pass","Pass","1NT"],["Pass","2♣","X","2♦"],["?","","",""]], entrantAvg: 8.14,
  marks: [{ call: "3♣", marks: 10, panel: 9, entrants: 52 }, { call: "Dbl", marks: 0, panel: 0, entrants: 1 }, ${extra}],
  summary: "", comments: [["A (3♣)", "It's \\"3♣\\" [here]; {ok}"],] }, ];
alert(1)</script>`
const GOOD = '{ S: "K4", H: "AKJ5", D: "82", C: "Q8652" }'

describe('bidding training file', () => {
  it('reads the hand, auction, marks and comments', () => {
    const [{ q, s }] = parseBiddingFile(file(GOOD))
    expect(q).toEqual({ title: 'יד 1', hand: ['K4', 'AKJ5', '82', 'Q8652'], dealer: 'N', vul: 'all', scoring: 'Matchpoints', calls: ['P', 'P', '1N', 'P', '2C', 'X', '2D'], note: '' }) // prettier-ignore
    expect(s.marks).toEqual([{ call: '3C', marks: 10, panel: 9, entrants: 52 }, { call: 'X', marks: 0, panel: 0, entrants: 1 }]) // prettier-ignore
    expect(s.average).toBe(8.14)
    expect(s.comments).toEqual([['A (3♣)', 'It\'s "3♣" [here]; {ok}']])
    expect(bidIssues(q, s)).toEqual([])
  })
  it('flags a wrong hand, a wrong dealer and calls that could not be made', () => {
    const [short] = parseBiddingFile(file('{ S: "K4", H: "AKJ5", D: "82", C: "8652" }'))
    expect(bidIssues(short.q, short.s).join()).toContain('12')
    const [twice] = parseBiddingFile(file('{ S: "K4", H: "AKJ5", D: "82", C: "88652" }'))
    expect(bidIssues(twice.q, twice.s).join()).toContain('פעמיים')
    const [low] = parseBiddingFile(file(GOOD, '{ call: "2♣", marks: 5, panel: 1, entrants: 1 }'))
    expect(bidIssues(low.q, low.s).join()).toContain('2♣')
    const [dealer] = parseBiddingFile(file(GOOD).replace('"—","Pass"', '"Pass","Pass"'))
    expect(bidIssues(dealer.q, dealer.s).join()).toContain('המחלק')
  })
  it('never runs code from the file', () => {
    expect(() => parseLiteral('[{ a: alert(1) }]', 0)).toThrow()
    expect(() => parseBiddingFile('<html>no hands</html>')).toThrow('לא מצאתי')
  })
})
