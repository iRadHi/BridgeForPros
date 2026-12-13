import { useEffect, useMemo, useState } from 'react'
import { SEATS, SUITS, nextSeat, seatName, showContract, showLead, type Board, type Seat } from '../lib/board'
import { SUIT_LETTERS, completeDeal, legalCards, replay, scoreResult, startOf, type PlayedCard } from '../lib/play'

const suitSym = (s: string) => SUITS[SUIT_LETTERS.indexOf(s)]
const isRed = (card: string) => card[0] === 'H' || card[0] === 'D'
const rankText = (card: string) => (card[1] === 'T' ? '10' : card[1])
const partner = (s: Seat) => nextSeat(nextSeat(s))

function Card({ card, onClick, dim, small }: { card: string; onClick?: () => void; dim?: boolean; small?: boolean }) {
  const cls = ['pcard', isRed(card) ? 'red' : '', dim ? 'dim' : '', onClick ? 'play' : '', small ? 'mini' : '']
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
 */
export default function PlayTable({
  board,
  solution,
  onClose,
  onSavePosition,
}: {
  board: Board
  /** Hands from the solution's diagram – pass only to someone allowed to see the solution. */
  solution?: Board['hands'] | null
  onClose: () => void
  /** Coach only: save the cards played so far as the question's position (undefined = clear). */
  onSavePosition?: (played: string[] | undefined) => void
}) {
  const [deal, setDeal] = useState(() => completeDeal(board, solution))
  /** null = at the question's position. */
  const [moves, setMoves] = useState<string[] | null>(null)
  const [contract, setContract] = useState(board.contract)
  const [declarer, setDeclarer] = useState<Seat | null>(board.declarer)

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
    () => (ready ? startOf(board, deal!, contract, declarer!) : []),
    [ready, board, deal, contract, declarer],
  )
  const played = moves ?? start
  const setPlayed = (f: (p: string[]) => string[]) => setMoves(f(played))
  const st = useMemo(
    () => (ready ? replay(deal!, contract, declarer!, played) : null),
    [ready, deal, contract, declarer, played],
  )
  // The coach may go back before the question's position (to record it again); players may not.
  const floor = onSavePosition ? 0 : start.length
  const canRecord = !!onSavePosition && !!board.contract && !!board.declarer
  const savedHere = (board.played ?? []).join() === played.join() && !!board.played?.length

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
                onClick={() => setPlayed((p) => p.slice(0, -1))}
              >
                ↶
              </button>
              <button
                type="button"
                className="icon-btn"
                title="התחל מחדש"
                disabled={moves === null}
                onClick={() => setMoves(null)}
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
              <p className="pre">{board.text}</p>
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
                  setDeal(completeDeal(board, solution))
                  setMoves(null)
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
                              onClick={legal?.has(c) ? () => setPlayed((p) => [...p, c]) : undefined}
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
              onAgain={() => setMoves(null)}
            />
          )}
        </>
      )}
    </div>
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
  onAgain: () => void
}) {
  const { diff, score } = scoreResult(p.contract, p.declarer, p.board.vul, p.tricks)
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
      <ol className="trick-list">
        {p.history.map((t, i) => (
          <li key={i}>
            <strong>{seatName[t.winner]}</strong> ·{' '}
            <span dir="ltr">
              {t.cards.map((c) => (
                <span key={c.card} className={isRed(c.card) ? 'red-suit' : undefined}>
                  {c.seat}:{suitSym(c.card[0])}
                  {rankText(c.card)}{' '}
                </span>
              ))}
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
