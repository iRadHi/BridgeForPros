import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  SEATS,
  SUITS,
  boardProblems,
  nextSeat,
  seatName,
  showAuction,
  showLead,
  vulName,
  type Board,
  type Seat,
} from '../lib/board'
import { botCard, dummyShown } from '../lib/bot'
import { analyse } from '../lib/dd'
import {
  SUIT_LETTERS,
  completeDeal,
  legalCards,
  playText,
  questionSide,
  replay,
  scoreResult,
  startOf,
  type Hands,
  type PlayState,
} from '../lib/play'
import { Snd, setSoundOn, soundOn } from '../lib/sound'
import Icon from './Icon'
import { AuctionGrid, Contract, ContractBox, InfoStrip, SeatPlate, TableView, TrickCards, useWide } from './match/Table'
import '../matches.css'

/** A card someone played, against the solver: how many tricks it cost (0 = best). */
interface Mark {
  cost: number
  best: string
}

const suitSym = (s: string) => SUITS[SUIT_LETTERS.indexOf(s)]
const isRed = (card: string) => card[0] === 'H' || card[0] === 'D'
const rankText = (card: string) => (card[1] === 'T' ? '10' : card[1])
const partner = (s: Seat) => nextSeat(nextSeat(s))
const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2

/**
 * Where the person sits by default: declarer in a declarer problem; in a defence problem the
 * defender whose hand the question shows (else the one the text points at, else the leader).
 */
/**
 * The seat the question puts the player in: the one defender whose hand it shows; else, after the
 * play it describes, whoever must decide now (declarer for dummy too); else read from the text.
 */
function questionSeat(board: Board, declarer: Seat | null, turn: Seat | null): Seat | null {
  if (!declarer) return null
  const shown = [nextSeat(declarer), partner(nextSeat(declarer))].filter((s) => board.hands[s])
  if (shown.length === 1) return shown[0]
  if (turn) return turn === declarer || turn === partner(declarer) ? declarer : turn
  const defence = shown.length > 0 || questionSide(board.text) === 'defence'
  if (!defence || shown.length === 2) return declarer
  if (shown.length === 1) return shown[0]
  return /partner leads/i.test(board.text) ? partner(nextSeat(declarer)) : nextSeat(declarer)
}

const showCard = (card: string) => suitSym(card[0]) + rankText(card)
/**
 * Play a board at the table of the matches. The person sits at one seat (as declarer they play dummy too)
 * and a single-dummy bot plays the others; the cards the person couldn't see at the table stay face
 * down until the end. Or the person plays all four hands, all open.
 * Hands the question doesn't show come from the solution's diagram (when given), else at random.
 * Play starts from the position the question describes (board.played, else after the lead).
 * With the real full deal and `solver`, a double-dummy solver marks each card the person played.
 */
export default function PlayTable({
  board,
  solution,
  solver,
  secretHands,
  onClose,
  onSavePosition,
  onAnswer,
  heading,
}: {
  board: Board
  /** The solution's diagram (hands + the real cards played) – only for someone allowed to see the solution. */
  solution?: Board | null
  /** The double-dummy solver may be used: it shows the answer, so only once the solution may be seen. */
  solver: boolean
  /** The hands taken from the solution stay face down: the player may not see the solution yet. */
  secretHands?: boolean
  onClose: () => void
  /** Coach only: save the cards played so far as the question's position (undefined = clear). */
  onSavePosition?: (played: string[] | undefined) => void
  /** The player may still answer: write the play as the answer (offered when the board succeeded). */
  onAnswer?: (text: string) => void
  /** Which homework, SET and question this is. */
  heading?: string
}) {
  const [deal, setDeal] = useState(() => completeDeal(board, solution?.hands))
  /** null = at the question's position. */
  const [moves, setMoves] = useState<string[] | null>(null)
  /** The furthest line played: going back keeps it, so forward can replay it. */
  const [line, setLine] = useState<string[]>([])
  const [contract, setContract] = useState(board.contract)
  const [declarer, setDeclarer] = useState<Seat | null>(board.declarer)
  /** Coach only: the seat chosen to play (null = all four hands). A player sits where the question says. */
  const [coachSeat, setCoachSeat] = useState<Seat | null>(null)
  const [hints, setHints] = useState(false)
  const [marks, setMarks] = useState<Record<number, Mark>>({})
  const [analysis, setAnalysis] = useState<{ key: string; tricks: Record<string, number> } | null>(null)
  const [ddError, setDdError] = useState(false)
  const [result, setResult] = useState(false)
  const [sound, setSound] = useState(soundOn())
  const wide = useWide()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const ready = !!(deal && contract && declarer)
  // The cards are dealt: when the board opens, and for a new random deal.
  useEffect(() => {
    if (!ready) return
    const t = setTimeout(() => Snd.deal())
    return () => clearTimeout(t)
  }, [ready, deal])
  const start = useMemo(
    () => (ready ? startOf(board, deal!, contract, declarer!, solution?.played) : []),
    [ready, board, deal, contract, declarer, solution],
  )
  /** Where the question puts the player: after the play it describes, the seat that must decide. */
  const seat = useMemo(
    () => questionSeat(board, declarer, ready && start.length > 1 ? replay(deal!, contract, declarer!, start).turn : null),
    [board, declarer, ready, start, deal, contract],
  )
  /** Where the person sits; null = plays all four hands. */
  const me = onSavePosition ? coachSeat : seat
  const played = moves ?? start
  const posKey = played.join()
  const st = useMemo(
    () => (ready ? replay(deal!, contract, declarer!, played) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- posKey stands for played
    [ready, deal, contract, declarer, posKey],
  )
  // The coach may go back before the question's position (to record it again); players may not.
  const floor = onSavePosition ? 0 : start.length
  const canRecord = !!onSavePosition && !!board.contract && !!board.declarer
  const recorded = solution?.played?.length ? solution.played : board.played
  const savedHere = !!recorded?.length && recorded.join() === posKey

  // ---- who plays which seat, and what the person sees ----
  const declarerSide = (s: Seat) => sameSide(s, declarer!)
  /** Seats the bot plays: all but the person's (and dummy, when the person is declarer). */
  const auto = (s: Seat) => ready && me !== null && s !== me && !(me === declarer && s === partner(declarer))
  const allOpen = me === null || !!st?.done
  /** Hands from a solution the player hasn't seen: face down even at the end. */
  const secret = (s: Seat) => !!secretHands && !!deal?.fromSolution.includes(s)
  /** At the table: your own hand, dummy once the lead is made – plus any hand the question shows you. */
  const visible = (s: Seat) =>
    (allOpen && !secret(s)) || s === me || !!board.hands[s] || (s === partner(declarer!) && !!st && dummyShown(st))

  // ---- double-dummy solver: only with the real full deal ----
  const canSolve = solver && ready && !!deal && !deal.random.length
  const here = analysis?.key === posKey ? analysis.tricks : null
  // Best for the side to move: most tricks for declarer's side, fewest for the defence.
  const bestValue = here && st ? (declarerSide(st.turn) ? Math.max : Math.min)(...Object.values(here)) : null
  const bestCard = here
    ? Object.keys(here)
        .filter((c) => here[c] === bestValue)
        .sort((a, z) => 'AKQJT98765432'.indexOf(z[1]) - 'AKQJT98765432'.indexOf(a[1]))[0]
    : null

  useEffect(() => {
    if (!canSolve || !st || st.done) return
    let live = true
    analyse(st, contract, declarer!)
      .then((tricks) => live && setAnalysis({ key: posKey, tricks }))
      .catch(() => live && setDdError(true))
    return () => {
      live = false
    }
  }, [canSolve, st, posKey, contract, declarer])

  /** Cards ahead of this position on the line played before (after going back). */
  const ahead = line.length > played.length && line.slice(0, played.length).join() === posKey ? line.slice(played.length) : []
  /** Play a card; a card off the line played before starts a new line (and drops the old marks). */
  const advance = (card: string) => {
    Snd.card()
    const n = played.length
    const p = [...played, card]
    if (ahead[0] !== card) {
      setLine(p)
      setMarks((m) => Object.fromEntries(Object.entries(m).filter(([i]) => Number(i) < n)))
    }
    setMoves(p)
  }
  const playCard = (card: string) => {
    advance(card)
    if (here && bestValue !== null && bestCard && !auto(st!.turn)) {
      const cost = Math.abs(bestValue - here[card])
      setMarks((m) => ({ ...m, [played.length]: { cost, best: bestCard } }))
    }
  }

  // The bot's seats: it deals the cards it can't see many times and plays the card that works best.
  const botTurn = !!st && !st.done && auto(st.turn)
  useEffect(() => {
    if (!botTurn) return
    let live = true
    let timer = 0
    const started = Date.now()
    botCard(st!, contract, declarer!, board)
      .then((card) => {
        // A moment to see the card coming, even when the bot answers at once.
        if (live) timer = window.setTimeout(() => advance(card), Math.max(0, 600 - (Date.now() - started)))
      })
      .catch(() => live && setDdError(true))
    return () => {
      live = false
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- st stands for the position; advance belongs to it
  }, [botTurn, st, contract, declarer, board])

  const goTo = (p: string[] | null) => setMoves(p)
  /** Back to the last card the person played (the solver's replies go too). */
  const undo = () => {
    const p = played.slice(0, -1)
    while (p.length > floor && auto(replay(deal!, contract, declarer!, p).turn)) p.pop()
    goTo(p)
  }
  /** Forward along the line played before: the next card the person played (and the solver's replies). */
  const redo = () => {
    Snd.card()
    const p = [...played, ahead[0]]
    let i = 1
    while (i < ahead.length && auto(replay(deal!, contract, declarer!, p).turn)) p.push(ahead[i++])
    goTo(p)
  }
  // The solver's verdict on a card shows at once only when every hand is open; else after the play.
  const lastMark = allOpen ? marks[played.length - 1] : undefined
  const showHints = hints && allOpen
  const leadCard = played[0] ?? board.lead

  // The last trick stays in view before the result covers it.
  const done = !!st?.done
  useEffect(() => {
    if (!done) return setResult(false)
    const t = setTimeout(() => setResult(true), 1500)
    return () => clearTimeout(t)
  }, [done])

  if (!deal || !ready || !st)
    return (
      <div className="mscreen lesson" role="dialog" aria-modal="true">
        <TopBar heading={heading ?? 'שחק את הבורד'} onClose={onClose} />
        {!deal ? (
          <div className="lesson-msg" dir="rtl">
            <p>אי אפשר לשחק את הבורד – יש בו סתירה שצריך לתקן:</p>
            <ul>
              {boardProblems(board).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ContractPicker
            initial={contract}
            initialDeclarer={declarer}
            onStart={(c, d) => {
              setContract(c)
              setDeclarer(d)
            }}
          />
        )}
      </div>
    )

  const by = declarer!
  const dummy = partner(by)
  const turn = st.done ? null : st.turn
  const hand = (s: Seat) => (visible(s) ? st.left[s] : st.left[s].length)
  const bottom = me ?? 'S'
  const role = me === null ? 'כל הידיים' : me === by ? `כרוז – ${seatName[me]} (ודומם)` : `מגן – ${seatName[me]}`
  /** The side the person (or the question, with all four hands) is on. */
  const declaring = me === null ? questionSide(board.text) === 'declarer' : declarerSide(me)
  const box = { contract, declarer: by, decl: st.declarerTricks, def: st.tricks.length - st.declarerTricks, declaring }
  const auction = board.dealer ? (
    <AuctionGrid s={{ dealer: board.dealer, vul: board.vul, calls: board.auction, alerts: {}, status: 'play' }} />
  ) : (
    <p className="lesson-none">{board.auction.length ? showAuction(board.auction) : 'המכרז לא ידוע'}</p>
  )

  const question = board.text && (
    <p className="pre" dir="auto">
      {board.text}
    </p>
  )

  return (
    <div className="mscreen lesson" role="dialog" aria-modal="true">
      <TopBar heading={heading ?? 'שחק את הבורד'} sub={`אתם: ${role}`} onClose={onClose}>
        <button type="button" title="בטל קלף" aria-label="בטל קלף" disabled={played.length <= floor} onClick={undo}>
          <Icon name="undo" />
        </button>
        <button type="button" title="קדימה" aria-label="קדימה" disabled={!ahead.length} onClick={redo}>
          <Icon name="redo" />
        </button>
        <button type="button" title="התחל מחדש" aria-label="התחל מחדש" disabled={moves === null} onClick={() => (Snd.deal(), goTo(null))}>
          <Icon name="restart" />
        </button>
      </TopBar>

      <div className="mstage">
        <div className="mplay">
          {!wide && (
            <InfoStrip {...box} label={board.text ? 'הכרזה ושאלה' : undefined}>
              {auction}
              {question}
            </InfoStrip>
          )}
          <TableView
            me={bottom}
            hands={{ N: hand('N'), E: hand('E'), S: hand('S'), W: hand('W') }}
            trump={contract[1] === 'N' ? null : contract[1]}
            turn={turn}
            legal={turn && !auto(turn) ? new Set(legalCards(st)) : null}
            onCard={playCard}
            values={showHints && turn ? here : null}
            best={bestValue}
            plate={(s) => (
              <SeatPlate
                seat={s}
                vul={board.vul}
                turn={s === turn}
                name={seatName[s]}
                roles={[s === by ? 'כרוז' : s === dummy ? 'דומם' : '', s === board.dealer ? 'מחלק' : '', deal.random.includes(s) ? 'אקראי' : '']}
              />
            )}
            center={
              played.length ? <TrickCards st={st} me={bottom} still tagLead /> : <span className="lesson-none">הובלה: {seatName[nextSeat(by)]}</span>
            }
          />
          {canSolve && allOpen && (
            <p className={`lesson-mark ${lastMark ? (lastMark.cost ? 'bad' : 'good') : ''}`} dir="rtl">
              {lastMark &&
                (lastMark.cost
                  ? `✗ ${showCard(played[played.length - 1])} עלה ${lastMark.cost === 1 ? 'לקיחה' : `${lastMark.cost} לקיחות`} – הכי טוב: ${showCard(lastMark.best)}`
                  : `✓ ${showCard(played[played.length - 1])} – משחק מיטבי`)}
            </p>
          )}
          {st.done ? (
            <p className="mmsgline" dir="rtl">
              המשחק הסתיים
              <button type="button" className="link" onClick={() => setResult(true)}>
                תוצאה
              </button>
            </p>
          ) : (
            <TurnLine st={st} bot={botTurn} />
          )}
        </div>

        <aside className="minfo" dir="rtl">
          {wide && (
            <section>
              <h4>חוזה</h4>
              <ContractBox {...box} />
            </section>
          )}
          {wide && (
            <section>
              <h4>הכרזה</h4>
              {auction}
            </section>
          )}
          <section className="lesson-tools">
            {onSavePosition && (
              <label>
                אני משחק:{' '}
                <select
                  value={me ?? 'all'}
                  onChange={(e) => setCoachSeat(e.target.value === 'all' ? null : (e.target.value as Seat))}
                >
                  <option value={by}>כרוז – {seatName[by]} (ודומם)</option>
                  <option value={nextSeat(by)}>מגן – {seatName[nextSeat(by)]}</option>
                  <option value={partner(nextSeat(by))}>מגן – {seatName[partner(nextSeat(by))]}</option>
                  <option value="all">את כל הידיים (הכל גלוי)</option>
                </select>
              </label>
            )}
            {canSolve && allOpen && (
              <label className="check">
                <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> הצג ניתוח
              </label>
            )}
            {showHints && bestValue !== null && (
              <p>
                צפי לכרוז: <strong>{bestValue}</strong> לקיחות
              </p>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={sound}
                onChange={(e) => {
                  setSoundOn(e.target.checked)
                  setSound(e.target.checked)
                }}
              />{' '}
              צלילים
            </label>
            {ddError && <p className="error">הפותר לא נטען</p>}
          </section>
          {canRecord && (
            <section className="lesson-tools">
              <h4>מצב השאלה</h4>
              <p>שחקו את הקלפים שמתוארים בשאלה ושמרו – השחקנים יתחילו מאותו מצב.</p>
              <button
                type="button"
                className="gold small"
                disabled={savedHere || !played.length}
                onClick={() => onSavePosition!(played)}
              >
                {savedHere ? '✓ נשמר כמצב השאלה' : `שמור כמצב השאלה (${played.length} קלפים)`}
              </button>
              {!!board.played?.length && (
                <button type="button" className="link" onClick={() => onSavePosition!(undefined)}>
                  נקה
                </button>
              )}
            </section>
          )}
          {wide && question && (
            <section>
              <h4>השאלה</h4>
              {question}
            </section>
          )}
          <BoardFacts
            board={board}
            deal={deal.hands}
            random={deal.random}
            hidden={SEATS.filter((s) => !visible(s))}
            declarer={by}
            lead={leadCard}
          />
          <section className="lesson-notes">
            {start.length > 0 && moves === null && (
              <p>
                המשחק מתחיל מהמצב שבשאלה ({start.length === 1 ? 'ההובלה כבר שוחקה' : `${start.length} קלפים כבר שוחקו`}).
              </p>
            )}
            {board.lead && !start.length && <p>הובלה בספר: {showLead(board.lead)}</p>}
            {deal.fromSolution.length > 0 && (
              <p>
                הידיים של {deal.fromSolution.map((s) => seatName[s]).join(' ו')} נלקחו מהפתרון
                {secretHands ? ' – הן נשארות סגורות עד שתראו את הפתרון.' : '.'}
              </p>
            )}
            {deal.random.length > 0 && (
              <p>
                הידיים של {deal.random.map((s) => seatName[s]).join(' ו')} לא מופיעות בשאלה וחולקו באקראי
                {deal.fitsAuction === true
                  ? ' – בהתאם למכרז (נקודות ואורכי סדרות).'
                  : deal.fitsAuction === false
                    ? ' – לא נמצאה חלוקה שמתאימה למכרז.'
                    : '.'}{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setDeal(completeDeal(board, solution?.hands))
                    setLine([])
                    setMarks({})
                    goTo(null)
                  }}
                >
                  חלק מחדש
                </button>
              </p>
            )}
            {!solver && <p>ניתוח כפול-דמה של הקלפים שלך ייפתח אחרי שתראו את הפתרון.</p>}
            {canSolve && allOpen && (
              <p>
                הניתוח מניח שכל הקלפים גלויים (כפול-דמה). לפעמים הקו הנכון לפי הסיכויים שונה – הפתרון בספר קובע.
              </p>
            )}
            {me !== null && (
              <p>
                המחשב משחק את שאר הידיים כמו שחקן חזק: הוא רואה רק מה שהיה רואה ליד השולחן, ובוחר קלף לפי
                הסיכויים על פני חלוקות אפשריות. כמגן הוא מאותת ב-Standard (גבוה מעודד, ספירה גבוה-נמוך = זוגי)
                והשלכות איטלקיות (אי-זוגי מעודד, זוגי – Lavinthal), ומוביל A מ-AK, עליון מרצף (נגד NT מ-AKxx
                או מ-KQxx בלי קלף שלישי ברצף – רביעי), רביעי מאונר ושני בלי אונר. הוא קורא את ההובלות והאיתותים של המגנים.
                {canSolve && ' סימוני ✓/✗ של הפותר יופיעו בסוף המשחק.'}
              </p>
            )}
          </section>
        </aside>
      </div>

      {st.done && result && (
        <Result
          contract={contract}
          declarer={by}
          board={board}
          st={st}
          marks={marks}
          won={declaring === st.declarerTricks >= Number(contract[0]) + 6}
          onAgain={() => (Snd.deal(), goTo(null))}
          onTable={() => setResult(false)}
          onAnswer={
            onAnswer &&
            (() => {
              onAnswer(playText(contract, by, st.tricks, st.declarerTricks))
              onClose()
            })
          }
        />
      )}
    </div>
  )
}

function TopBar(p: { heading: string; sub?: string; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="mtop" dir="rtl">
      <button type="button" className="mtop-back" aria-label="סגור" title="סגור" onClick={p.onClose}>
        <Icon name="close" />
      </button>
      <div className="mtop-info">
        <strong>{p.heading}</strong>
        {p.sub && <span>{p.sub}</span>}
      </div>
      <div className="mtop-actions">{p.children}</div>
    </header>
  )
}

/** Whose turn it is and, during a trick, whether they must follow the suit led. */
function TurnLine({ st, bot }: { st: PlayState; bot: boolean }) {
  const led = st.current[0]?.card[0]
  const canFollow = !!led && st.left[st.turn].some((c) => c[0] === led)
  return (
    <p className={bot ? 'mmsgline' : 'mmsgline mine'} dir="rtl" role="status">
      תור: <strong>{seatName[st.turn]}</strong>
      {bot
        ? ' · חושב…'
        : !led
          ? ' · מוביל ללקיחה – אפשר כל קלף'
          : canFollow
            ? ` · חובה לשרת ${suitSym(led)} (הובלה של ${seatName[st.current[0].seat]})`
            : ` · אין לו ${suitSym(led)} – אפשר כל קלף`}
    </p>
  )
}

const HCP: Record<string, number> = { A: 4, K: 3, Q: 2, J: 1 }
const hcp = (hand: string[]) => [...hand.join('')].reduce((n, r) => n + (HCP[r] ?? 0), 0)

/** Dealer, vulnerability, lead, and every hand's points and shape. */
function BoardFacts(p: {
  board: Board
  deal: Hands
  random: Seat[]
  /** Hands the person can't see yet: their points and shape stay hidden too. */
  hidden: Seat[]
  declarer: Seat
  lead: string
}) {
  const { board } = p
  return (
    <section>
      <h4>פרטי הבורד</h4>
      <dl className="lesson-facts">
        <dt>מחלק</dt>
        <dd>{board.dealer ? seatName[board.dealer] : '?'}</dd>
        <dt>פגיעות</dt>
        <dd>{board.vul ? vulName[board.vul] : '?'}</dd>
        <dt>הובלה</dt>
        <dd>
          {p.lead ? (
            <>
              <span className={isRed(p.lead) ? 'red' : undefined} dir="ltr">
                {showCard(p.lead)}
              </span>{' '}
              ({seatName[nextSeat(p.declarer)]})
            </>
          ) : (
            '—'
          )}
        </dd>
      </dl>
      <table className="lesson-hands">
        <thead>
          <tr>
            <th />
            <th>נק׳</th>
            {SUITS.map((x) => (
              <th key={x} className={x === '♥' || x === '♦' ? 'red' : undefined}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SEATS.map((s) => (
            <tr key={s}>
              <th>
                {seatName[s]}
                {p.random.includes(s) && <small> (אקראי)</small>}
              </th>
              <td>{p.hidden.includes(s) ? '?' : hcp(p.deal[s])}</td>
              {p.deal[s].map((h, i) => (
                <td key={i}>{p.hidden.includes(s) ? '?' : h.length}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Result(p: {
  contract: string
  declarer: Seat
  board: Board
  st: PlayState
  marks: Record<number, Mark>
  /** The player's side got what it wanted. */
  won: boolean
  onAgain: () => void
  /** Back to the finished table. */
  onTable: () => void
  onAnswer?: () => void
}) {
  const { won, st } = p
  useEffect(() => {
    if (won) Snd.win()
    else Snd.soft()
  }, [won])
  const { diff, score } = scoreResult(p.contract, p.declarer, p.board.vul, st.declarerTricks)
  const judged = Object.values(p.marks)
  const lost = judged.reduce((n, m) => n + m.cost, 0)
  const wrong = judged.filter((m) => m.cost).length
  const text = diff === 0 ? 'בוצע בדיוק' : diff > 0 ? `בוצע +${diff}` : `נכשל ב-${-diff}`
  return (
    <div className="mover">
      <div className="mresult" dir="rtl" role="dialog" aria-label="תוצאה">
        <div className="mresult-head lesson-result">
          <span>
            <Contract c={p.contract} /> ע״י {seatName[p.declarer]}
          </span>
          <strong className={won ? 'up' : 'down'}>{text}</strong>
          <span>{won ? 'כל הכבוד' : 'נסו שוב'}</span>
        </div>
        <dl className="mresult-facts">
          <div>
            <dt>לקיחות הכרוז</dt>
            <dd>{st.declarerTricks}</dd>
          </div>
          <div>
            <dt>לקיחות המגנים</dt>
            <dd>{13 - st.declarerTricks}</dd>
          </div>
          <div>
            <dt>ניקוד</dt>
            <dd dir="ltr">
              {score > 0 ? '+' : ''}
              {score}
            </dd>
          </div>
        </dl>
        {!p.board.vul && <p className="muted small">הפגיעות לא ידועה – הניקוד חושב כשאף אחד לא פגיע.</p>}
        {judged.length > 0 && (
          <p className={`lesson-mark ${lost ? 'bad' : 'good'}`}>
            {lost
              ? `לפי הפותר: ${wrong === 1 ? 'קלף אחד עלה' : `${wrong} קלפים עלו`} ${lost === 1 ? 'לקיחה' : `${lost} לקיחות`} (סימון ✗)`
              : `לפי הפותר: כל ${judged.length} הקלפים ששיחקת היו מיטביים ✓`}
          </p>
        )}
        <h4>מהלך המשחק</h4>
        <ol className="lesson-tricks">
          {st.tricks.map((t, i) => (
            <li key={i}>
              <strong>{seatName[t.winner]}</strong> ·{' '}
              <span dir="ltr">
                {t.cards.map((c, j) => (
                  <span key={c.card} className={isRed(c.card) ? 'red' : undefined}>
                    {c.seat}:{showCard(c.card)}
                    {p.marks[i * 4 + j]?.cost ? <b>✗</b> : ''}{' '}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
        <div className="mresult-actions">
          {p.onAnswer && won && (
            <button type="button" className="gold" onClick={p.onAnswer}>
              הפוך את המשחק לתשובה
            </button>
          )}
          <button type="button" className={p.onAnswer && won ? 'secondary' : 'gold'} onClick={p.onAgain}>
            שחק שוב
          </button>
          <button type="button" className="secondary" onClick={p.onTable}>
            חזרה לשולחן
          </button>
        </div>
      </div>
    </div>
  )
}

/** The question gave no contract or declarer: choose them before playing. */
function ContractPicker(p: { initial: string; initialDeclarer: Seat | null; onStart: (c: string, d: Seat) => void }) {
  const [level, setLevel] = useState(p.initial[0] || '4')
  const [strain, setStrain] = useState(p.initial[1] || 'S')
  const [dbl, setDbl] = useState(p.initial.slice(2))
  const [decl, setDecl] = useState<Seat>(p.initialDeclarer ?? 'S')
  return (
    <div className="lesson-pick card" dir="rtl">
      <p>בשאלה לא מופיע חוזה או כרוז. בחרו כדי לשחק:</p>
      <div className="row">
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="רמה">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <select value={strain} onChange={(e) => setStrain(e.target.value)} aria-label="סדרה">
          <option value="C">♣</option>
          <option value="D">♦</option>
          <option value="H">♥</option>
          <option value="S">♠</option>
          <option value="N">NT</option>
        </select>
        <select value={dbl} onChange={(e) => setDbl(e.target.value)} aria-label="כפל">
          <option value="">—</option>
          <option value="X">X</option>
          <option value="XX">XX</option>
        </select>
        <select value={decl} onChange={(e) => setDecl(e.target.value as Seat)} aria-label="כרוז">
          {SEATS.map((s) => (
            <option key={s} value={s}>
              {seatName[s]}
            </option>
          ))}
        </select>
      </div>
      <button type="button" className="gold" onClick={() => p.onStart(level + strain + dbl, decl)}>
        התחל לשחק
      </button>
    </div>
  )
}
