/**
 * The bot's judgment in the auction. Conventions go by the rules (bidbot.ts); for the rest – how high, in
 * which suit, double or pass – it deals the hidden hands many times to fit the calls made, bids every
 * candidate call out to the end on each deal with all four hands bidding by the rules, solves the final
 * contracts double-dummy, and leaves the rule's call only for one that is clearly worth more IMPs.
 * It uses only its own hand and the calls.
 */
import { SEATS, type Seat, type Vul } from './board'
import { hcpOf } from './auction'
import { auctionResult, bidRank, imps, isBid, isLegalCall, lastBid, seatOfCall } from './bidding'
import { botCall, bySystem, readAuction, withAlert, type BotCall, type Read, type Shown } from './bidbot'
import { cardTricks, ddRequest } from './dd'
import { legalCards, replay, scoreResult, type Hands } from './play'

/** Deals per round, and the most rounds: another one only while a doubt is left. */
const DEALS = 10
const ROUNDS = 5
/** IMPs a call has to win on average over the rule's call, which partner reads best. */
const EDGE = 0.6
/** … and by this many standard errors, so it isn't the luck of the deals. */
const SURE = 1.5
/** Pulling a game partner chose takes more. */
const PULL = 1.5

const SUITS = 'SHDC'
const PACK = [...SUITS].flatMap((_, i) => [...'AKQJT98765432'].map((r) => i + r))
const fits = (h: string[], w: Shown) => {
  const p = hcpOf(h)
  return p >= w.min - 1 && p <= w.max + 1 && h.every((x, i) => x.length >= w.len[i] && x.length <= w.cap[i])
}

/** Deals that fit what every call showed; those where the rules would have called the same come first. */
function deals(hand: string[], dealer: Seat, calls: string[], vul: Vul, read: Read, reads: (c: string[]) => Read, n: number, rnd: () => number): Hands[] {
  const me = seatOfCall(dealer, calls.length)
  const mine = new Set(hand.flatMap((h, i) => [...h].map((r) => i + r)))
  const rest = PACK.filter((c) => !mine.has(c))
  const width = (s: Seat) => read.shown[s].max - read.shown[s].min - 4 * read.shown[s].len.reduce((a, b) => a + b, 0)
  const order = SEATS.filter((s) => s !== me).sort((a, b) => width(a) - width(b))
  const take = (pool: string[]) => {
    // 13 cards at random moved to the front.
    for (let i = 0; i < 13; i++) {
      const j = i + Math.floor(rnd() * (pool.length - i))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
    const h = ['', '', '', '']
    for (const c of pool.slice(0, 13).sort((a, b) => PACK.indexOf(a) - PACK.indexOf(b))) h[Number(c[0])] += c[1]
    return h
  }
  const found: { hands: Hands; key: number }[] = []
  const want = n * 6
  const until = Date.now() + 250
  for (let tries = 0; found.length < want && tries < 6000 && (tries % 16 || Date.now() < until); tries++) {
    const pool = [...rest]
    const hands = { [me]: hand } as Hands
    let ok = false
    for (let t = 0; t < 30 && !ok; t++) ok = fits((hands[order[0]] = take(pool)), read.shown[order[0]])
    if (!ok) continue
    const two = pool.slice(13)
    ok = false
    for (let t = 0; t < 12 && !ok; t++) {
      hands[order[1]] = take(two)
      if (!fits(hands[order[1]], read.shown[order[1]])) continue
      ok = fits((hands[order[2]] = take(two.slice(13))), read.shown[order[2]])
    }
    if (!ok) continue
    let likely = 1
    calls.forEach((c, i) => {
      const s = seatOfCall(dealer, i)
      if (s === me) return
      const before = calls.slice(0, i)
      if (botCall(hands[s], dealer, before, vul, reads(before)).call !== c) likely *= c === 'P' ? 0.4 : 0.25
    })
    found.push({ hands, key: Math.log(rnd()) / likely })
  }
  return found.sort((a, b) => b.key - a.key).slice(0, n).map((f) => f.hands)
}

/** Calls worth trying besides the rule's. */
function candidates(hand: string[], dealer: Seat, calls: string[], read: Read, rule: string): string[] {
  const me = seatOfCall(dealer, calls.length)
  const k = SEATS.indexOf(me) % 2
  const p = read.shown[SEATS[(SEATS.indexOf(me) + 2) % 4]]
  const last = lastBid(calls)!
  const theirs = calls.lastIndexOf(last) % 2 !== calls.length % 2
  const hcp = hcpOf(hand)
  const together = hand.map((h, i) => h.length + p.len[i])
  const out = new Set([rule])
  const add = (c: string) => {
    if (!isLegalCall(calls, c) || (isBid(c) && bidRank(c) > bidRank('7N'))) return
    // Only calls partner takes as they are meant.
    const tag = readAuction(dealer, [...calls, c]).tags[calls.length]
    if (c === 'P' || ['', 'pen', 'rkc', 'quant', 'supX', 'negX', 'tox', 'cueR', 'maxX'].includes(tag)) out.add(c)
  }
  const game = (c: string) => c[0] >= '5' || c === '3N' || (c[0] === '4' && 'HS'.includes(c[1]))
  if (!(calls.at(-1) === 'P' && p.forcing) && !(read.gf[k] && !theirs && !game(last))) add('P')
  if (theirs) add('X')
  const most = hcp + Math.min(p.max, p.min + 8)
  const cheap = (s: string) => {
    for (let l = 1; l <= 7; l++) if (bidRank(l + s) > bidRank(last)) return l
    return 8
  }
  if (most >= 21 || theirs) {
    if (most >= 22) add('3N')
    ;[...SUITS].forEach((s, i) => {
      const m = i < 2
      if (together[i] >= 7 || hand[i].length >= 7) {
        add((m ? 4 : 5) + s)
        if (theirs && together[i] >= 9) add(5 + s)
      }
      if (together[i] >= 7 || hand[i].length >= 6) {
        const l = cheap(s)
        if (l <= (m ? 3 : 4)) add(l + s)
        if (l < (m ? 3 : 4) && together[i] >= 8) add(l + 1 + s)
      }
    })
    if (cheap('N') <= 2 && most >= 21) add('2N')
  }
  if (hcp + p.max >= 29 && most >= 27) {
    add('4N')
    ;[...SUITS].forEach((s, i) => together[i] >= 8 && most >= 29 && add('6' + s))
    if (most >= 31) add('6N')
  }
  return [...out]
}

/** The bot's call. */
export async function botBid(hand: string[], dealer: Seat, calls: string[], vul: Vul, rnd: () => number = Math.random): Promise<BotCall> {
  const read = readAuction(dealer, calls)
  const rule = botCall(hand, dealer, calls, vul, read)
  if (!lastBid(calls) || bySystem(hand, dealer, calls, vul, read)) return rule
  const me = seatOfCall(dealer, calls.length)
  const list = candidates(hand, dealer, calls, read, rule.call)
  if (list.length < 2) return rule

  const known = new Map<string, Read>()
  const reads = (c: string[]) => {
    const key = c.join()
    if (!known.has(key)) known.set(key, readAuction(dealer, c))
    return known.get(key)!
  }
  const we = 'NS'.includes(me)
  /** Our score when this call is made and the auction is bid out on this deal. */
  const value = async (hands: Hands, call: string) => {
    const all = [...calls, call]
    let end
    while (!(end = auctionResult(dealer, all)) && all.length < 60) {
      const s = seatOfCall(dealer, all.length)
      all.push(botCall(hands[s], dealer, all, vul, reads([...all])).call)
    }
    if (!end?.contract) return 0
    let { contract } = end
    // Either hand of a side takes the same tricks but for the lead: one solve serves both.
    const st = replay({ hands, random: [], fromSolution: [] }, contract, 'NS'.includes(end.declarer!) ? 'S' : 'E', [])
    const side = await cardTricks(ddRequest(st, st.left, contract[0] + contract[1]), legalCards(st))
    const tricks = 13 - Math.max(...Object.values(side))
    // Two down where both sides bid, or high up, is doubled at the table.
    const down = Number(contract[0]) + 6 - tricks
    const both = [0, 1].every((k) => all.some((c, i) => i % 2 === k && isBid(c)))
    if (!contract.includes('X') && down >= (both ? 2 : 3) && Number(contract[0]) >= 3) contract += 'X'
    const { score } = scoreResult(contract, end.declarer!, vul, tricks)
    return 'NS'.includes(end.declarer!) === we ? score : -score
  }

  const won = new Map<string, number[]>(list.map((c) => [c, []]))
  /** Average IMPs over the rule's call, and how sure: the average in standard errors. */
  const worth = (c: string) => {
    const w = won.get(c)!
    const mean = w.reduce((a, b) => a + b, 0) / w.length
    return { mean, sure: mean / Math.sqrt((w.reduce((a, b) => a + (b - mean) ** 2, 0) + 9) / w.length ** 2) }
  }
  const last = lastBid(calls)!
  const partnerGame = calls.at(-2) === last && /^(3N|4[HS]|5.|6.)$/.test(last)
  const edge = partnerGame && !/^[45]N$/.test(rule.call) ? PULL : EDGE
  let open = list.filter((c) => c !== rule.call)
  for (let round = 0; round < ROUNDS && open.length; round++) {
    const some = deals(hand, dealer, calls, vul, read, reads, DEALS, rnd)
    if (some.length < DEALS / 2) break
    await Promise.all(
      some.map(async (hands) => {
        const base = await value(hands, rule.call)
        await Promise.all(open.map(async (c) => void won.get(c)!.push(imps((await value(hands, c)) - base))))
      }),
    )
    // Calls that don't look better are out.
    open = open.filter((c) => worth(c).mean >= (round ? edge / 2 : -0.3))
    if (open.some((c) => worth(c).sure > 3)) break
  }
  const best = open.sort((a, b) => worth(b).mean - worth(a).mean)[0]
  return best && worth(best).mean >= edge && worth(best).sure > SURE ? withAlert(dealer, calls, best) : rule
}
