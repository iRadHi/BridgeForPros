import { useEffect, useMemo, useState } from 'react'
import { SEATS, SUITS, nextSeat, seatName, showContract, showLead, type Board, type Seat } from '../lib/board'
import { analyse } from '../lib/dd'
import { SUIT_LETTERS, completeDeal, legalCards, replay, scoreResult, startOf, type PlayedCard } from '../lib/play'

/** Who the person at the table plays; the solver plays the rest. */
type Mode = 'all' | 'declarer' | 'defence'
/** A card someone played, against the solver: how many tricks it cost (0 = best). */
interface Mark {
  cost: number
  best: string
}

const suitSym = (s: string) => SUITS[SUIT_LETTERS.indexOf(s)]
const isRed = (card: string) => card[0] === 'H' || card[0] === 'D'
const rankText = (card: string) => (card[1] === 'T' ? '10' : card[1])
const partner = (s: Seat) => nextSeat(nextSeat(s))

const showCard = (card: string) => suitSym(card[0]) + rankText(card)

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
  const cls = [
    'pcard',
    isRed(card) ? 'red' : '',
    dim ? 'dim' : '',
    onClick ? 'play' : '',
    small ? 'mini' : '',
    best ? 'best' : '',
  ]
  return (
    <button
      type="button"
      className={cls.join(' ')}
      disabled={!onClick}
      onClick={onClick}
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
 * Play a board with all four hands open (option A): click the cards of every seat in turn.
 * Hands the question doesn't show come from the solution's diagram (when given), else at random.
 * Play starts from the position the question describes (board.played, else after the lead).
 * With the real full deal and `solver`, a double-dummy solver can play some seats and marks each card.
 */
export default function PlayTable({
  board,
  solution,
  solver,
  onClose,
  onSavePosition,
}: {
  board: Board
  /** The solution's diagram (hands + the real cards played) – only for someone allowed to see the solution. */
  solution?: Board | null
  /** The double-dummy solver may be used: it shows the answer, so only once the solution may be seen. */
  solver: boolean
  onClose: () => void
  /** Coach only: save the cards played so far as the question's position (undefined = clear). */
  onSavePosition?: (played: string[] | undefined) => void
}) {
  const [deal, setDeal] = useState(() => completeDeal(board, solution?.hands))
  /** null = at the question's position. */
  const [moves, setMoves] = useState<string[] | null>(null)
  const [contract, setContract] = useState(board.contract)
  const [declarer, setDeclarer] = useState<Seat | null>(board.declarer)
  const [mode, setMode] = useState<Mode>('all')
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

  // ---- double-dummy solver: only with the real full deal ----
  const canSolve = solver && ready && !!deal && !deal.random.length
  const declarerSide = (s: Seat) => SEATS.indexOf(s) % 2 === SEATS.indexOf(declarer!) % 2
  const auto = (s: Seat) => canSolve && (mode === 'declarer' ? !declarerSide(s) : mode === 'defence' && declarerSide(s))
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

  const playCard = (card: string) => {
    if (here && bestValue !== null && bestCard && !auto(st!.turn)) {
      const cost = Math.abs(bestValue - here[card])
      setMarks((m) => ({ ...m, [played.length]: { cost, best: bestCard } }))
    }
    setMoves([...played, card])
  }

  // The solver's seats play the best card (the lowest of equals), a moment after the position settles.
  useEffect(() => {
    if (!st || st.done || !auto(st.turn) || !bestCard) return
    const t = window.setTimeout(() => setMoves([...played, bestCard]), 600)
    return () => window.clearTimeout(t)
  })

  const goTo = (p: string[] | null) => {
    const n = (p ?? start).length
    setMarks((m) => Object.fromEntries(Object.entries(m).filter(([i]) => Number(i) < n)))
    setMoves(p)
  }
  /** Back to the last card the person played (the solver's replies go too). */
  const undo = () => {
    const p = played.slice(0, -1)
    while (p.length > floor && auto(replay(deal!, contract, declarer!, p).turn)) p.pop()
    goTo(p)
  }
  const lastMark = marks[played.length - 1]

  const vulSeat = (s: Seat) =>
    board.vul === 'all' ||
    (board.vul === 'ns' && (s === 'N' || s === 'S')) ||
    (board.vul === 'ew' && (s === 'E' || s === 'W'))

  return (
    <div className="play-overlay" role="dialog" aria-modal="true">
      <div className="play-bar">
        <div className="play-info">
          {ready ? (
            <>
              <strong className="play-contract">
                <ContractText c={contract} />
              </strong>{' '}
              <span>· {seatName[declarer!]}</span>
              {hints && bestValue !== null && <span className="play-tricks">צפי לכרוז: {bestValue}</span>}
              {st && (
                <span className="play-tricks">
                  כרוז {st.declarerTricks} · מגנים {st.tricks.length - st.declarerTricks}
                </span>
              )}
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
        <p className="play-msg">אי אפשר לשחק את הבורד: הידיים שהוזנו לא תקינות (צריך 13 קלפים בכל יד, בלי כפילויות).</p>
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
            <p className="play-note">הידיים של {deal.fromSolution.map((s) => seatName[s]).join(' ו')} נלקחו מהפתרון.</p>
          )}
          {deal.random.length > 0 && (
            <p className="play-note">
              הידיים של {deal.random.map((s) => seatName[s]).join(' ו')} לא מופיעות בשאלה וחולקו באקראי.{' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  setDeal(completeDeal(board, solution?.hands))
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

          {canSolve ? (
            <div className="play-solver" dir="rtl">
              <label>
                אני משחק:{' '}
                <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  <option value="all">את כל הידיים</option>
                  <option value="declarer">כרוז ודומם (המחשב מגן)</option>
                  <option value="defence">מגנים (המחשב כרוז)</option>
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> 💡 הצג ניתוח
              </label>
              {ddError && <span className="error">הפותר לא נטען</span>}
            </div>
          ) : (
            !solver && <p className="play-note">🔒 ניתוח ומשחק אוטומטי ייפתחו אחרי שתראו את הפתרון.</p>
          )}
          {lastMark && (
            <p className={`play-mark ${lastMark.cost ? 'bad' : 'good'}`} dir="rtl">
              {lastMark.cost
                ? `✗ ${showCard(played[played.length - 1])} עלה ${lastMark.cost === 1 ? 'לקיחה' : `${lastMark.cost} לקיחות`} – הכי טוב: ${showCard(lastMark.best)}`
                : `✓ ${showCard(played[played.length - 1])} – משחק מיטבי`}
            </p>
          )}
          {canSolve && (
            <p className="play-note small-note">
              הניתוח מניח שכל הקלפים גלויים (כפול-דמה). לפעמים הקו הנכון לפי הסיכויים שונה – הפתרון בספר קובע.
            </p>
          )}

          {!st!.done && <TurnLine st={st!} />}

          <div className="play-table" dir="ltr">
            {SEATS.map((s) => {
              const turn = !st!.done && st!.turn === s
              const legal = turn ? new Set(legalCards(st!)) : null
              const cards = st!.left[s]
              const role = s === declarer ? 'כרוז' : s === partner(declarer!) ? 'דומם' : ''
              return (
                <div key={s} className={`play-hand seat-${s}${turn ? ' turn' : ''}`}>
                  <div className={`seat-tag${vulSeat(s) ? ' vul' : ''}`} dir="rtl">
                    {seatName[s]}
                    {role && <span className="seat-role"> · {role}</span>}
                    {deal.random.includes(s) && <span className="seat-role"> · אקראי</span>}
                  </div>
                  <div className="suits">
                    {[...SUIT_LETTERS].map((suit) => {
                      const inSuit = cards.filter((c) => c[0] === suit)
                      if (!inSuit.length) return null
                      return (
                        <div key={suit} className="suit-cards">
                          {inSuit.map((c) => (
                            <Card
                              key={c}
                              card={c}
                              dim={!!legal && !legal.has(c)}
                              onClick={legal?.has(c) && !auto(s) ? () => playCard(c) : undefined}
                              value={hints && turn && here ? here[c] : undefined}
                              best={hints && turn && here?.[c] === bestValue}
                            />
                          ))}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            <Trick st={st!} declarer={declarer!} />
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
            />
          )}
        </>
      )}
    </div>
  )
}

/** Whose turn it is and, during a trick, whether they must follow the suit led. */
function TurnLine({ st }: { st: NonNullable<ReturnType<typeof replay>> }) {
  const led = st.current[0]?.card[0]
  const canFollow = !!led && st.left[st.turn].some((c) => c[0] === led)
  return (
    <p className="turn-line" dir="rtl">
      תור: <strong>{seatName[st.turn]}</strong>
      {!led
        ? ' · מוביל ללקיחה – אפשר כל קלף'
        : canFollow
          ? ` · חובה לשרת ${suitSym(led)} (הובלה של ${seatName[st.current[0].seat]})`
          : ` · אין לו ${suitSym(led)} – אפשר כל קלף`}
    </p>
  )
}

/** The middle of the table: the trick being played, or the last trick with its winner. */
function Trick({ st, declarer }: { st: NonNullable<ReturnType<typeof replay>>; declarer: Seat }) {
  const last = st.tricks[st.tricks.length - 1]
  const showing: PlayedCard[] = st.current.length ? st.current : (last?.cards ?? [])
  const winner = st.current.length ? null : last?.winner
  return (
    <div className="play-center">
      <div className="compass">
        {SEATS.map((s) => (
          <span key={s} className={`c-${s}${st.turn === s && !st.done ? ' on' : ''}`}>
            {s}
          </span>
        ))}
      </div>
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

function Result(p: {
  contract: string
  declarer: Seat
  board: Board
  tricks: number
  history: { cards: PlayedCard[]; winner: Seat }[]
  marks: Record<number, Mark>
  onAgain: () => void
}) {
  const { diff, score } = scoreResult(p.contract, p.declarer, p.board.vul, p.tricks)
  const judged = Object.values(p.marks)
  const lost = judged.reduce((n, m) => n + m.cost, 0)
  const text = diff === 0 ? 'בוצע בדיוק' : diff > 0 ? `בוצע +${diff}` : `נכשל ב-${-diff}`
  return (
    <div className="play-result" dir="rtl">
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
      <button type="button" className="gold" onClick={p.onAgain}>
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
