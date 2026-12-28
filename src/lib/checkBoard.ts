/**
 * Is a board safe to give to the players? Checks the hands, the auction and the position the question
 * describes, by the rules of the game alone. What it returns is kept with the board (Board.issues):
 * the players' play table opens only when it's empty.
 */
import { SEATS, boardProblems, contractFromAuction, emptyBoard, nextSeat, seatName, type Board } from './board'
import { completeDeal, playablePrefix, seatsOfPlay, type Deal } from './play'
import { fullDeal, heroOf, missingCard, readPlay, readStory } from './playText'

/** The first thing wrong with an auction, or null. */
export function auctionProblem(b: Board): string | null {
  const { auction, dealer } = b
  if (!auction.length) return null
  if (auction.includes('?')) return 'בהכרזה יש קריאה שלא זוהתה (?)'
  if (!dealer) return 'חסר מחלק'
  const RANK = 'CDHSN'
  let last = -1
  let lastAt = -1
  let doubled = ''
  let passes = 0
  for (const [i, c] of auction.entries()) {
    if (passes === 3 && lastAt >= 0) return 'בהכרזה יש קריאות אחרי שהסתיימה'
    if (c === 'P') {
      passes++
      continue
    }
    passes = 0
    if (c === 'X' || c === 'XX') {
      const theirs = lastAt >= 0 && (i - lastAt) % 2 === 1
      if (c === 'X' ? !theirs || doubled !== '' : lastAt < 0 || theirs || doubled !== 'X') return 'בהכרזה יש כפל לא חוקי'
      doubled = c
      continue
    }
    const height = Number(c[0]) * 5 + RANK.indexOf(c[1])
    if (height <= last) return `ההכרזה לא חוקית: קריאה ${i + 1} נמוכה מהקודמת`
    last = height
    lastAt = i
    doubled = ''
  }
  if (lastAt < 0 || passes < 3) return 'ההכרזה לא הסתיימה בשלושה Pass'
  const made = contractFromAuction(dealer, auction)!
  if (made.contract !== b.contract || made.declarer !== b.declarer) return 'ההכרזה לא מובילה לחוזה הרשום'
  return null
}

/** The solution's hands are of another deal than the question's (showing the question's own again is fine). */
const clashes = (q: Board, deal: Deal, solution?: Board['hands'] | null) =>
  !!solution && deal.random.length > 0 && SEATS.some((s) => solution[s] && !SEATS.some((t) => q.hands[t]?.join() === solution[s]!.join()))

/**
 * A solution's explanation may go on to a second example, with its own auction and hands: when they don't
 * fit the question, that diagram isn't its solution. (A diagram with no auction that doesn't fit stays, and
 * checkBoard reports it: the wrong solution may have been uploaded.)
 */
export function withoutOtherExample(q: Board, sol: Board): Board {
  const deal = sol.auction.length ? completeDeal(q, sol.hands) : null
  return deal && clashes(q, deal, sol.hands) ? { ...emptyBoard(), text: sol.text, source: sol.source } : sol
}

/**
 * What stops this board from being played as the question describes it. [] = nothing.
 * solution = the solution's diagram. byHand = a person set the position: only the rules are checked,
 * not whether the text was fully read.
 */
export function checkBoard(b: Board, solution?: Board['hands'] | null, byHand = false): string[] {
  const out = boardProblems(b)
  const bidding = auctionProblem(b)
  if (bidding) out.push(bidding)
  if (!b.contract || !b.declarer) out.push('חסר חוזה או כרוז')
  if (out.length) return out

  const declarer = b.declarer!
  const played = b.played?.length ? b.played : b.lead ? [b.lead] : []
  const deal = completeDeal(b, solution)
  if (!deal || playablePrefix(deal, b.contract, declarer, played).length < played.length)
    return ['אחד הקלפים ששוחקו לא חוקי במצב הזה']
  if (clashes(b, deal, solution)) out.push('הידיים בפתרון לא מתאימות לידיים בשאלה')

  // Who is to play now: the seat of one more card.
  const seats = seatsOfPlay(b.contract, declarer, [...played, 'Sx'])
  const turn = seats[seats.length - 1]
  const defenders = [nextSeat(declarer), nextSeat(nextSeat(nextSeat(declarer)))]
  // Declarer's hand and no defender's: "you lead the four of hearts" is declarer leading.
  const hero = b.hands[declarer] && !defenders.some((s) => b.hands[s]) ? declarer : heroOf(b, declarer, b.text)
  const trick = seats.slice(played.length - (played.length % 4), -1)
  const dummy = nextSeat(nextSeat(declarer))
  const reached =
    hero === declarer
      ? turn === declarer || turn === dummy
      : // Others may still play to this trick before the defender: the bot plays them.
        turn === hero || (trick.length > 0 && !trick.includes(hero))
  if (!reached) out.push(`התור אצל ${seatName[turn]}, אבל השאלה פונה אל ${seatName[hero]}`)

  if (!byHand) {
    const full = fullDeal(b, solution)
    const story = readStory(b, full)
    // Read without the solution: a rank it gives is one the text names, so it must show in the position.
    const told = readPlay(b)
    const missing = missingCard(b.text, full ? story.cards : played)
    if (story.unread?.trim()) out.push(`לא הובן בטקסט: "${story.unread.trim()}"`)
    else if (story.cards.length > 1 || played.length > 1) {
      if (story.cards.length !== played.length || told.some((c, i) => c[1] !== 'x' && c === story.cards[i] && played[i] !== c))
        out.push('הקלפים ששוחקו לא תואמים לסיפור בטקסט')
      else if (missing) out.push(`קלף שמוזכר בטקסט לא שוחק: "${missing.trim()}"`)
    }
    if (!/\?|\bp[li]an (?:the|your) (?:play|defen[cs]e)\b/i.test(b.text)) out.push('לא נמצאה שאלה בטקסט')
  }
  return out
}
