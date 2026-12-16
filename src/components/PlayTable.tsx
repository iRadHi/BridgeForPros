import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import {
  SEATS,
  SUITS,
  boardProblems,
  nextSeat,
  seatName,
  showAuction,
  showCall,
  showContract,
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
  type PlayedCard,
} from '../lib/play'
import { Snd } from '../lib/sound'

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
/** A hand in a row: ♠♥♣♦, so the colours alternate. */
const fanOrder = (cards: string[]) => [...'SHCD'].flatMap((suit) => cards.filter((c) => c[0] === suit))

function Card({
  card,
  onClick,
  dim,
  small,
  value,
  best,
}: {
  card: string
  onClick?: () => void
  dim?: boolean
  small?: boolean
  /** Solver: declarer's tricks if this card is played. */
  value?: number
  best?: boolean
}) {
  const [pressed, setPressed] = useState(false)
  const cls = [
    'pcard',
    isRed(card) ? 'red' : '',
    dim ? 'dim' : '',
    onClick ? 'play' : '',
    small ? 'mini' : '',
    best ? 'best' : '',
    pressed ? 'pressed' : '',
  ]
  // On a phone the finger hides the card: while it's held down, show it bigger.
  const release = () => setPressed(false)
  return (
    <button
      type="button"
      className={cls.join(' ')}
      disabled={!onClick}
      onClick={onClick}
      onPointerDown={onClick ? () => setPressed(true) : undefined}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      aria-label={suitSym(card[0]) + rankText(card)}
    >
      <span className="r">{rankText(card)}</span>
      <span className="s">{suitSym(card[0])}</span>
      {value !== undefined && <span className="dd-val">{value}</span>}
    </button>
  )
}

function ContractText({ c }: { c: string }) {
  const text = showContract(c)
  return <span className={c[1] === 'H' || c[1] === 'D' ? 'red-suit' : undefined}>{text}</span>
}

/**
 * Play a board at a table (option A). The person sits at one seat (as declarer they play dummy too)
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
  /** The person chose to see every hand during play. */
  const [reveal, setReveal] = useState(false)
  const [hints, setHints] = useState(false)
  const [marks, setMarks] = useState<Record<number, Mark>>({})
  const [analysis, setAnalysis] = useState<{ key: string; tricks: Record<string, number> } | null>(null)
  const [ddError, setDdError] = useState(false)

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
  const allOpen = me === null || reveal || !!st?.done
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
    const p = [...played, ahead[0]]
    let i = 1
    while (i < ahead.length && auto(replay(deal!, contract, declarer!, p).turn)) p.push(ahead[i++])
    goTo(p)
  }
  // The solver's verdict on a card shows at once only when every hand is open; else after the play.
  const lastMark = allOpen ? marks[played.length - 1] : undefined
  const showHints = hints && allOpen
  const leadCard = played[0] ?? board.lead

  const vulSeat = (s: Seat) =>
    board.vul === 'all' ||
    (board.vul === 'ns' && (s === 'N' || s === 'S')) ||
    (board.vul === 'ew' && (s === 'E' || s === 'W'))

  return (
    <div className="play-overlay" role="dialog" aria-modal="true">
      <div className="play-bar">
        <div className="play-info">
          {heading && <span className="play-heading">{heading}</span>}
          {ready ? (
            <>
              <strong className="play-contract">
                <ContractText c={contract} />
              </strong>{' '}
              <span>· {seatName[declarer!]}</span>
              {showHints && bestValue !== null && <span className="play-tricks">צפי לכרוז: {bestValue}</span>}
              {st && <TrickPiles decl={st.declarerTricks} def={st.tricks.length - st.declarerTricks} />}
            </>
          ) : (
            <strong>שחק את הבורד</strong>
          )}
        </div>
        <div className="play-actions">
          {ready && (
            <>
              <button
                type="button"
                className="icon-btn"
                title="בטל קלף"
                disabled={played.length <= floor}
                onClick={undo}
              >
                ↶
              </button>
              <button
                type="button"
                className="icon-btn"
                title="קדימה"
                disabled={!ahead.length}
                onClick={redo}
              >
                ↷
              </button>
              <button
                type="button"
                className="icon-btn"
                title="התחל מחדש"
                disabled={moves === null}
                onClick={() => goTo(null)}
              >
                ⟲
              </button>
            </>
          )}
          <button type="button" className="icon-btn" aria-label="סגור" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      {!deal ? (
        <div className="play-msg" dir="rtl">
          <p>אי אפשר לשחק את הבורד – יש בו סתירה שצריך לתקן:</p>
          <ul>
            {boardProblems(board).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : !ready ? (
        <ContractPicker
          initial={contract}
          initialDeclarer={declarer}
          onStart={(c, d) => {
            setContract(c)
            setDeclarer(d)
          }}
        />
      ) : (
        <>
          {board.text && (
            <details className="play-question" dir="rtl">
              <summary>📄 השאלה</summary>
              <p className="pre" dir="auto">
                {board.text}
              </p>
            </details>
          )}
          {deal.fromSolution.length > 0 && (
            <p className="play-note">
              הידיים של {deal.fromSolution.map((s) => seatName[s]).join(' ו')} נלקחו מהפתרון
              {secretHands ? ' – הן נשארות סגורות עד שתראו את הפתרון.' : '.'}
            </p>
          )}
          {deal.random.length > 0 && (
            <p className="play-note">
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
          {board.lead && !start.length && <p className="play-note">הובלה בספר: {showLead(board.lead)}</p>}
          {start.length > 0 && moves === null && (
            <p className="play-note">
              המשחק מתחיל מהמצב שבשאלה ({start.length === 1 ? 'ההובלה כבר שוחקה' : `${start.length} קלפים כבר שוחקו`}).
            </p>
          )}
          {canRecord && (
            <div className="play-record" dir="rtl">
              <span>מאמן: שחקו את הקלפים שמתוארים בשאלה ושמרו – השחקנים יתחילו מאותו מצב.</span>
              <button
                type="button"
                className="gold small"
                disabled={savedHere || !played.length}
                onClick={() => onSavePosition!(played)}
              >
                {savedHere ? '✓ נשמר כמצב השאלה' : `📍 שמור כמצב השאלה (${played.length} קלפים)`}
              </button>
              {!!board.played?.length && (
                <button type="button" className="link" onClick={() => onSavePosition!(undefined)}>
                  נקה
                </button>
              )}
            </div>
          )}

          <div className="play-solver" dir="rtl">
            {onSavePosition ? (
              <label>
                אני משחק:{' '}
                <select
                  value={me ?? 'all'}
                  onChange={(e) => setCoachSeat(e.target.value === 'all' ? null : (e.target.value as Seat))}
                >
                  <option value={declarer!}>כרוז – {seatName[declarer!]} (ודומם)</option>
                  <option value={nextSeat(declarer!)}>מגן – {seatName[nextSeat(declarer!)]}</option>
                  <option value={partner(nextSeat(declarer!))}>מגן – {seatName[partner(nextSeat(declarer!))]}</option>
                  <option value="all">את כל הידיים (הכל גלוי)</option>
                </select>
              </label>
            ) : (
              me && (
                <span>
                  אתם משחקים: <strong>{me === declarer ? `כרוז – ${seatName[me]} (ודומם)` : `מגן – ${seatName[me]}`}</strong>
                </span>
              )
            )}
            {me !== null && !st!.done && !(secretHands && deal.fromSolution.length) && (
              <label className="check">
                <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> 👁 הצג את כל
                הידיים
              </label>
            )}
            {canSolve && allOpen && (
              <label className="check">
                <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> 💡 הצג ניתוח
              </label>
            )}
            {ddError && <span className="error">הפותר לא נטען</span>}
          </div>
          {!solver && <p className="play-note">🔒 ניתוח כפול-דמה של הקלפים שלך ייפתח אחרי שתראו את הפתרון.</p>}
          {me !== null && (
            <p className="play-note small-note">
              🤖 המחשב משחק את שאר הידיים כמו שחקן חזק: הוא רואה רק מה שהיה רואה ליד השולחן, ובוחר קלף לפי
              הסיכויים על פני חלוקות אפשריות. כמגן הוא מאותת ב-Standard (גבוה מעודד, ספירה גבוה-נמוך = זוגי)
              והשלכות איטלקיות (אי-זוגי מעודד, זוגי – Lavinthal), ומוביל A מ-AK, עליון מרצף (נגד NT מ-KQxx –
              רביעי), רביעי מאונר ושני בלי אונר. הוא קורא את ההובלות והאיתותים של המגנים.
              {canSolve && ' סימוני ✓/✗ של הפותר יופיעו בסוף המשחק.'}
            </p>
          )}
          {lastMark && (
            <p className={`play-mark ${lastMark.cost ? 'bad' : 'good'}`} dir="rtl">
              {lastMark.cost
                ? `✗ ${showCard(played[played.length - 1])} עלה ${lastMark.cost === 1 ? 'לקיחה' : `${lastMark.cost} לקיחות`} – הכי טוב: ${showCard(lastMark.best)}`
                : `✓ ${showCard(played[played.length - 1])} – משחק מיטבי`}
            </p>
          )}
          {canSolve && allOpen && (
            <p className="play-note small-note">
              הניתוח מניח שכל הקלפים גלויים (כפול-דמה). לפעמים הקו הנכון לפי הסיכויים שונה – הפתרון בספר קובע.
            </p>
          )}

          {!st!.done && <TurnLine st={st!} bot={botTurn} />}

          <div className="play-main">
            <div className="play-table" dir="ltr">
              <DealerBox board={board} />
              {SEATS.map((s) => {
                const turn = !st!.done && st!.turn === s
                const legal = turn ? new Set(legalCards(st!)) : null
                return (
                  <div key={s} className={`play-hand seat-${s}${turn ? ' turn' : ''}`}>
                    <div className="fan">
                      {visible(s)
                        ? fanOrder(st!.left[s]).map((c) => (
                            <div key={c} className="slot">
                              <Card
                                card={c}
                                dim={!!legal && !legal.has(c)}
                                onClick={legal?.has(c) && !auto(s) ? () => playCard(c) : undefined}
                                value={showHints && turn && here ? here[c] : undefined}
                                best={showHints && turn && here?.[c] === bestValue}
                              />
                            </div>
                          ))
                        : st!.left[s].map((_, i) => (
                            <div key={i} className="slot">
                              <span className="pcard back" aria-hidden="true" />
                            </div>
                          ))}
                    </div>
                  </div>
                )
              })}
              <Trick st={st!} declarer={declarer!} contract={contract} vulSeat={vulSeat} random={deal.random} />
              <div className="table-corner tricks-box" dir="rtl">
                <TrickPiles decl={st!.declarerTricks} def={st!.tricks.length - st!.declarerTricks} />
                <div className="corner-contract" dir="ltr">
                  <ContractText c={contract} /> {declarer}
                </div>
              </div>
            </div>
            <BoardInfo
              board={board}
              deal={deal.hands}
              random={deal.random}
              hidden={SEATS.filter((s) => !visible(s))}
              contract={contract}
              declarer={declarer!}
              lead={leadCard}
            />
          </div>

          {st!.done && (
            <Result
              contract={contract}
              declarer={declarer!}
              board={board}
              tricks={st!.declarerTricks}
              history={st!.tricks}
              marks={marks}
              onAgain={() => goTo(null)}
              success={(me === null ? questionSide(board.text) === 'declarer' : declarerSide(me)) ? 'made' : 'down'}
              onAnswer={
                onAnswer &&
                (() => {
                  onAnswer(playText(contract, declarer!, st!.tricks, st!.declarerTricks))
                  onClose()
                })
              }
            />
          )}
        </>
      )}
    </div>
  )
}

/** Whose turn it is and, during a trick, whether they must follow the suit led. */
function TurnLine({ st, bot }: { st: NonNullable<ReturnType<typeof replay>>; bot: boolean }) {
  const led = st.current[0]?.card[0]
  const canFollow = !!led && st.left[st.turn].some((c) => c[0] === led)
  return (
    <p className="turn-line" dir="rtl">
      תור: <strong>{seatName[st.turn]}</strong>
      {bot ? (
        <span className="bot-thinking"> · 🤖 חושב…</span>
      ) : !led ? (
        ' · מוביל ללקיחה – אפשר כל קלף'
      ) : canFollow ? (
        ` · חובה לשרת ${suitSym(led)} (הובלה של ${seatName[st.current[0].seat]})`
      ) : (
        ` · אין לו ${suitSym(led)} – אפשר כל קלף`
      )}
    </p>
  )
}

/** The middle of the table: the seats' name tags on its edges and the trick being played (or the last one). */
function Trick({
  st,
  declarer,
  contract,
  vulSeat,
  random,
}: {
  st: NonNullable<ReturnType<typeof replay>>
  declarer: Seat
  contract: string
  vulSeat: (s: Seat) => boolean
  random: Seat[]
}) {
  const last = st.tricks[st.tricks.length - 1]
  const showing: PlayedCard[] = st.current.length ? st.current : (last?.cards ?? [])
  const winner = st.current.length ? null : last?.winner
  return (
    <div className="play-center">
      {SEATS.map((s) => {
        const role = s === declarer ? 'כרוז' : s === partner(declarer) ? 'דומם' : random.includes(s) ? 'אקראי' : ''
        return (
          <div key={s} className={`seat-pill at-${s}${st.turn === s && !st.done ? ' on' : ''}`} dir="rtl">
            <span className={`seat-letter${vulSeat(s) ? ' vul' : ''}`}>{s}</span>
            <span>{seatName[s]}</span>
            {role && <span className="seat-role">{role}</span>}
            {s === declarer && (
              <span className="pill-contract" dir="ltr">
                {showContract(contract)}
              </span>
            )}
          </div>
        )
      })}
      {showing.map((p) => (
        <div key={p.card} className={`trick-card at-${p.seat}${winner === p.seat ? ' won' : ''}`}>
          <Card card={p.card} small />
          {st.current.length > 0 && p === st.current[0] && <span className="lead-tag">הובלה</span>}
        </div>
      ))}
      {!st.current.length && !st.tricks.length && (
        <span className="center-hint">הובלה: {seatName[nextSeat(declarer)]}</span>
      )}
    </div>
  )
}

/** Tricks as at the table: a standing card for declarer's side, a lying one for the defence. */
function TrickPiles({ decl, def }: { decl: number; def: number }) {
  return (
    <div className="trick-piles" dir="rtl">
      <span className="pile up" title="לקיחות הכרוז">
        <b>{decl}</b>
        <small>כרוז</small>
      </span>
      <span className="pile down" title="לקיחות המגנים">
        <b>{def}</b>
        <small>מגנים</small>
      </span>
    </div>
  )
}

/** Top-left corner: dealer (D) and vulnerability (red = vulnerable side). */
function DealerBox({ board }: { board: Board }) {
  const vul = (s: Seat) =>
    board.vul === 'all' ||
    (board.vul === 'ns' && (s === 'N' || s === 'S')) ||
    (board.vul === 'ew' && (s === 'E' || s === 'W'))
  return (
    <div className="table-corner dealer-box" title="מחלק ופגיעות">
      {SEATS.map((s) => (
        <span key={s} className={`db-${s}${vul(s) ? ' vul' : ''}${board.dealer === s ? ' dealer' : ''}`}>
          {board.dealer === s ? 'D' : s}
        </span>
      ))}
    </div>
  )
}

const HCP: Record<string, number> = { A: 4, K: 3, Q: 2, J: 1 }
const hcp = (hand: string[]) => [...hand.join('')].reduce((n, r) => n + (HCP[r] ?? 0), 0)

/** Contract, dealer, vulnerability, lead, the whole auction and every hand's points and shape. */
function BoardInfo(p: {
  board: Board
  deal: Hands
  random: Seat[]
  /** Hands the person can't see yet: their points and shape stay hidden too. */
  hidden: Seat[]
  contract: string
  declarer: Seat
  lead: string
}) {
  const { board } = p
  const cols: Seat[] = ['W', 'N', 'E', 'S']
  const cells: (string | null)[] = board.dealer ? [...Array(cols.indexOf(board.dealer)).fill(null), ...board.auction] : []
  const rows: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 4) rows.push(cells.slice(i, i + 4))
  const redCall = (c: string) => c[1] === 'H' || c[1] === 'D'
  return (
    <aside className="board-info" dir="rtl">
      <div className="bi-contract">
        <strong dir="ltr">
          <ContractText c={p.contract} />
        </strong>
        <span>ע״י {seatName[p.declarer]}</span>
      </div>
      <dl className="bi-facts">
        <dt>מחלק</dt>
        <dd>{board.dealer ? seatName[board.dealer] : '?'}</dd>
        <dt>פגיעות</dt>
        <dd>{board.vul ? vulName[board.vul] : '?'}</dd>
        <dt>הובלה</dt>
        <dd>
          {p.lead ? (
            <>
              <span className={isRed(p.lead) ? 'red-suit' : undefined} dir="ltr">
                {showCard(p.lead)}
              </span>{' '}
              ({seatName[nextSeat(p.declarer)]})
            </>
          ) : (
            '—'
          )}
        </dd>
      </dl>

      <h4>מכרז</h4>
      {rows.length ? (
        <table className="bi-auction" dir="ltr">
          <thead>
            <tr>
              {cols.map((s) => (
                <th key={s} className={s === board.dealer ? 'dealer' : undefined}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {cols.map((_, j) => (
                  <td key={j} className={r[j] && redCall(r[j]!) ? 'red-suit' : undefined}>
                    {r[j] ? showCall(r[j]!) : ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted-note">{board.auction.length ? showAuction(board.auction) : 'המכרז לא ידוע'}</p>
      )}

      <h4>חלוקה</h4>
      <table className="bi-hands">
        <thead>
          <tr>
            <th />
            <th>נק׳</th>
            {SUITS.map((x) => (
              <th key={x} className={x === '♥' || x === '♦' ? 'red-suit' : undefined}>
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
                {p.random.includes(s) && <span className="muted-note"> (אקראי)</span>}
              </th>
              <td>{p.hidden.includes(s) ? '?' : hcp(p.deal[s])}</td>
              {p.deal[s].map((h, i) => (
                <td key={i}>{p.hidden.includes(s) ? '?' : h.length}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </aside>
  )
}

/**
 * The end of the play, big for a moment: the contract made or failed, celebrated when that's what the
 * player's side wanted. Goes away by itself or on a tap.
 */
function EndBanner({ made, won }: { made: boolean; won: boolean }) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    if (won) Snd.win()
    else Snd.wrong()
    const t = setTimeout(() => setShown(false), 2800)
    return () => clearTimeout(t)
  }, [won])
  if (!shown) return null
  return (
    <div className={`end-banner ${won ? 'won' : 'lost'}`} role="status" onClick={() => setShown(false)}>
      {won && (
        <div className="end-burst" aria-hidden>
          {[...'♠♥♦♣♠♥♦♣♠♥♦♣'].map((s, i) => (
            <span key={i} style={{ '--i': i } as CSSProperties} className={s === '♥' || s === '♦' ? 'red' : ''}>
              {s}
            </span>
          ))}
        </div>
      )}
      <div className="end-card">
        <strong>{made ? 'החוזה בוצע!' : 'החוזה נכשל!'}</strong>
        <span>{won ? 'כל הכבוד 🎉' : 'נסו שוב'}</span>
      </div>
    </div>
  )
}

function Result(p: {
  contract: string
  declarer: Seat
  board: Board
  tricks: number
  history: { cards: PlayedCard[]; winner: Seat }[]
  marks: Record<number, Mark>
  onAgain: () => void
  /** What counts as success for the player's side. */
  success: 'made' | 'down'
  onAnswer?: () => void
}) {
  const { diff, score } = scoreResult(p.contract, p.declarer, p.board.vul, p.tricks)
  const judged = Object.values(p.marks)
  const lost = judged.reduce((n, m) => n + m.cost, 0)
  const text = diff === 0 ? 'בוצע בדיוק' : diff > 0 ? `בוצע +${diff}` : `נכשל ב-${-diff}`
  const won = (diff >= 0) === (p.success === 'made')
  return (
    <div className="play-result" dir="rtl">
      <EndBanner key={String(won)} made={diff >= 0} won={won} />
      <h3 className={diff >= 0 ? 'made' : 'down'}>
        <ContractText c={p.contract} /> ע״י {seatName[p.declarer]}: {text}
        <span className="score" dir="ltr">
          {score > 0 ? '+' : ''}
          {score}
        </span>
      </h3>
      {!p.board.vul && <p className="muted small">הפגיעות לא ידועה – הניקוד חושב כשאף אחד לא פגיע.</p>}
      {judged.length > 0 && (
        <p className={lost ? 'play-mark bad' : 'play-mark good'}>
          {lost
            ? `לפי הפותר: ${judged.filter((m) => m.cost).length} קלפים עלו ${lost === 1 ? 'לקיחה' : `${lost} לקיחות`} (מסומנים ✗)`
            : `לפי הפותר: כל ${judged.length} הקלפים ששיחקת היו מיטביים ✓`}
        </p>
      )}
      <ol className="trick-list">
        {p.history.map((t, i) => (
          <li key={i}>
            <strong>{seatName[t.winner]}</strong> ·{' '}
            <span dir="ltr">
              {t.cards.map((c, j) => {
                const m = p.marks[i * 4 + j]
                return (
                  <span key={c.card} className={isRed(c.card) ? 'red-suit' : undefined}>
                    {c.seat}:{suitSym(c.card[0])}
                    {rankText(c.card)}
                    {m?.cost ? <b className="dd-bad">✗</b> : ''}{' '}
                  </span>
                )
              })}
            </span>
          </li>
        ))}
      </ol>
      {p.onAnswer && won && (
        <button type="button" className="gold" onClick={p.onAnswer}>
          ✍ הפוך את המשחק לתשובה
        </button>
      )}
      <button type="button" className={p.onAnswer ? 'secondary' : 'gold'} onClick={p.onAgain}>
        שחק שוב
      </button>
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
    <div className="play-pick card" dir="rtl">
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
