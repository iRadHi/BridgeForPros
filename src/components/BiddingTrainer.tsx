/** Bidding training, the player's side: a hand and its auction, one final call, then the experts – and a ranking at the end. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { check, db, scoreOf, type Answer, type Question, type Solution, type Task } from '../lib/api'
import type { BidQuestion, BidSolution } from '../lib/bidTraining'
import { SUITS, seatName, showCall, showHolding, vulName, type Seat } from '../lib/board'
import { isBid, isLegalCall, seatOfCall } from '../lib/bidding'
import { Snd } from '../lib/sound'
import { Call, vulnerable } from './match/Table'
import Stars from './Stars'
import '../matches.css'

const isRed = (i: number) => i === 1 || i === 2

/** A call that reads left to right inside Hebrew too. */
const Bid = ({ c }: { c: string }) => (
  <bdi dir="ltr">
    <Call c={c} />
  </bdi>
)

/** Text with red hearts and diamonds; bids in it read left to right inside Hebrew too. */
export const Suited = ({ children }: { children: string }): ReactNode =>
  children.split(/([1-7]?[♣♦♥♠])/).map((s, i) =>
    i % 2 ? (
      <bdi key={i} dir="ltr">
        {s.slice(0, -1)}
        <span className={/[♥♦]/.test(s) ? 'suit-r' : undefined}>{s.slice(-1)}</span>
      </bdi>
    ) : (
      s
    ),
  )

/** The hand and the auction so far. */
export function BidProblem({ q }: { q: BidQuestion }) {
  const cols: Seat[] = ['W', 'N', 'E', 'S']
  const me = seatOfCall(q.dealer, q.calls.length)
  return (
    <div className="bt-problem">
      <p className="muted small">
        {q.vul && `פגיעים: ${vulName[q.vul]} · `}מחלק: {seatName[q.dealer]}
        {q.scoring && (
          <>
            {' · '}
            <bdi dir="ltr">{q.scoring}</bdi>
          </>
        )}
      </p>
      <div className="bt-hand" dir="ltr">
        {q.hand.map((h, i) => (
          <div key={i}>
            <span className={isRed(i) ? 'suit red' : 'suit'}>{SUITS[i]}</span>
            <span>{showHolding(h)}</span>
          </div>
        ))}
      </div>
      <div className="mauction" dir="ltr">
        <div className="mauction-head">
          {cols.map((s) => (
            <span key={s} className={vulnerable(q.vul, s) ? 'vul' : ''}>
              {seatName[s]}
              {s === me && ' (אתם)'}
            </span>
          ))}
        </div>
        <div className="mauction-body">
          {cols.slice(0, cols.indexOf(q.dealer)).map((s) => (
            <span key={s} />
          ))}
          {q.calls.map((c, i) => (
            <span key={i} className="cell">
              <Bid c={c} />
            </span>
          ))}
          <span className="cell waiting">?</span>
        </div>
      </div>
      {q.note && (
        <p className="small bt-note" dir="auto">
          <Suited>{q.note}</Suited>
        </p>
      )}
    </div>
  )
}

/** Marks, votes and comments, with the player's own call marked. */
export function Experts({ s, call, whose = 'שלך' }: { s: BidSolution; call?: string; whose?: string }) {
  const listed = s.marks.some((m) => m.call === call)
  return (
    <div className="bt-experts">
      {s.summary && (
        <p>
          <Suited>{s.summary}</Suited>
        </p>
      )}
      <table className="data">
        <thead>
          <tr>
            <th>הכרזה</th>
            <th>ניקוד</th>
            <th>מומחים</th>
            <th>משתתפים</th>
          </tr>
        </thead>
        <tbody>
          {s.marks.map((m) => (
            <tr key={m.call} className={m.call === call ? 'mine' : undefined}>
              <td>
                <Bid c={m.call} />
                {m.call === call && <span className="small"> {whose}</span>}
              </td>
              <td>{m.marks}</td>
              <td>{m.panel}</td>
              <td>{m.entrants}%</td>
            </tr>
          ))}
          {call && !listed && (
            <tr className="mine">
              <td>
                <Bid c={call} />
                <span className="small"> {whose}</span>
              </td>
              <td>0</td>
              <td>0</td>
              <td>—</td>
            </tr>
          )}
        </tbody>
      </table>
      {s.comments.length > 0 && (
        <>
          <h4>מה אמרו המומחים</h4>
          <div className="bt-comments" dir="ltr">
            {s.comments.map(([who, text], i) => (
              <div key={i}>
                <strong>
                  <Suited>{who}</Suited>
                </strong>
                <p>
                  <Suited>{text}</Suited>
                </p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default function BiddingTrainer(p: {
  task: Task
  questions: Question[]
  answers: Map<string, Answer>
  solutions: Map<string, Solution>
  me: string
  /** Reload the homework: the answer was marked and its solution opened. */
  onAnswered: () => Promise<void>
}) {
  const qs = p.questions.filter((q) => q.bidding)
  const marksOf = (q: Question) => p.answers.get(q.id)?.marks ?? null
  const firstOpen = qs.findIndex((q) => marksOf(q) === null)
  const finished = qs.length > 0 && firstOpen < 0
  // The hand on screen; qs.length = the summary.
  const [at, setAt] = useState(finished ? qs.length : Math.max(0, firstOpen))
  const [pick, setPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const top = useRef<HTMLDivElement>(null)

  if (!qs.length) return <p className="empty">עוד אין ידיים בסעיף הזה</p>

  const go = (i: number) => {
    setAt(i)
    setPick(null)
    setError(null)
    top.current?.scrollIntoView({ block: 'nearest' })
  }
  const q = qs[at]
  const answer = q && p.answers.get(q.id)
  const marks = q ? marksOf(q) : null
  const solution = q && p.solutions.get(q.id)?.bidding

  const submit = async () => {
    if (!q || !pick) return
    setBusy(true)
    setError(null)
    try {
      const m = check(await db().rpc('answer_bidding', { p_question: q.id, p_call: pick })) as number
      Snd[m >= 8 ? 'correct' : m >= 4 ? 'partial' : 'wrong']()
      await p.onAnswered()
      setPick(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const callButton = (c: string, cls: string) => (
    <button
      key={c}
      type="button"
      className={`${cls}${pick === c ? ' picked' : ''}`}
      aria-pressed={pick === c}
      disabled={busy || !isLegalCall(q.bidding!.calls, c)}
      onClick={() => setPick(c)}
    >
      {isBid(c) ? (
        <>
          {c[0]}
          <i>{showCall(c).slice(1)}</i>
        </>
      ) : (
        showCall(c)
      )}
    </button>
  )

  return (
    <div className="bt" ref={top}>
      <div className="bt-steps">
        {qs.map((x, i) => (
          <button
            key={x.id}
            type="button"
            className={`${i === at ? 'on' : ''}${marksOf(x) === null ? '' : ' done'}`}
            aria-label={`יד ${i + 1}${marksOf(x) === null ? '' : `, ${marksOf(x)} מתוך 10`}`}
            onClick={() => go(i)}
          >
            <b>{i + 1}</b>
            <small>{marksOf(x) ?? '–'}</small>
          </button>
        ))}
        {finished && (
          <button type="button" className={at === qs.length ? 'on sum' : 'sum'} onClick={() => go(qs.length)}>
            סיכום
          </button>
        )}
      </div>

      {q ? (
        <>
          <h4>
            יד {at + 1} מתוך {qs.length}
          </h4>
          <div className="bt-grid">
            <BidProblem q={q.bidding!} />
            {marks === null ? (
              <div>
                <div className="mbox full" dir="ltr">
                  <div className="mbox-grid">
                    {[...'NSHDC'].map((u) =>
                      [1, 2, 3, 4, 5, 6, 7].map((l) => callButton(l + u, u === 'N' ? 'nt' : u === 'H' || u === 'D' ? 'red' : 'black')),
                    )}
                  </div>
                  <div className="mbox-row calls">
                    {callButton('P', 'pass')}
                    {callButton('X', 'dbl')}
                    {callButton('XX', 'rdbl')}
                  </div>
                </div>
                <div className="bt-confirm">
                  <button className="gold" disabled={!pick || busy} onClick={submit}>
                    {pick ? (
                      <>
                        אישור: <bdi dir="ltr">{showCall(pick)}</bdi>
                      </>
                    ) : (
                      'בחרו הכרזה'
                    )}
                  </button>
                  <span className="muted small">אחרי האישור אי אפשר לשנות</span>
                </div>
              </div>
            ) : (
              <div className="bt-result">
                <p>
                  ההכרזה שלך: <Bid c={answer!.answer} />
                </p>
                <strong className="bt-marks">
                  <bdi dir="ltr">{marks}/10</bdi>
                </strong>
                {typeof solution?.average === 'number' && <p className="muted">ממוצע המשתתפים בתחרות: {solution.average}</p>}
                <button className="gold" onClick={() => go(at + 1 < qs.length ? at + 1 : finished ? qs.length : firstOpen)}>
                  {at + 1 < qs.length ? 'היד הבאה' : finished ? 'לסיכום ולדירוג' : `חזרה ליד ${firstOpen + 1}`}
                </button>
              </div>
            )}
          </div>
          {error && <p className="error">{error}</p>}
          {marks !== null && solution && <Experts s={solution} call={answer!.answer} />}
        </>
      ) : (
        <Summary task={p.task} qs={qs} answers={p.answers} solutions={p.solutions} me={p.me} />
      )}
    </div>
  )
}

function Summary(p: { task: Task; qs: Question[]; answers: Map<string, Answer>; solutions: Map<string, Solution>; me: string }) {
  const total = p.qs.reduce((n, q) => n + (p.answers.get(q.id)?.marks ?? 0), 0)
  const average = p.qs.reduce((n, q) => n + (p.solutions.get(q.id)?.bidding?.average ?? 0), 0)
  return (
    <div className="bt-summary">
      <div className="bt-total">
        <strong>
          <bdi dir="ltr">
            {total}/{p.qs.length * 10}
          </bdi>
        </strong>
        <Stars
          score={scoreOf(
            p.qs.map((q) => q.id),
            (id) => p.answers.get(id),
          )}
        />
        {average > 0 && <span className="muted">ממוצע המשתתפים בתחרות: {average.toFixed(1)}</span>}
      </div>
      <Ranking task={p.task} count={p.qs.length} me={p.me} />
    </div>
  )
}

interface Rank {
  player_id: string
  name: string
  answered: number
  points: number
}

/** The homework's players by their total. Players who haven't finished are listed last, without a place. */
export function Ranking({ task, count, me }: { task: Task; count: number; me?: string }) {
  const [rows, setRows] = useState<Rank[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    db()
      .rpc('bidding_ranking', { p_task: task.id })
      .then(({ data, error }) => (error ? setError(error.message) : setRows(data as Rank[])))
  }, [task.id])
  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="muted">טוען דירוג…</p>
  const done = rows.filter((r) => r.answered >= count)
  const rest = rows.filter((r) => r.answered < count)
  return (
    <div>
      <h4>דירוג</h4>
      <table className="data bt-ranking">
        <tbody>
          {done.map((r) => (
            <tr key={r.player_id} className={r.player_id === me ? 'mine' : undefined}>
              <td>{done.findIndex((x) => x.points === r.points) + 1}</td>
              <td>{r.name}</td>
              <td>
                <bdi dir="ltr">
                  {r.points}/{count * 10}
                </bdi>
              </td>
            </tr>
          ))}
          {rest.map((r) => (
            <tr key={r.player_id} className="muted">
              <td>–</td>
              <td>{r.name}</td>
              <td>{r.answered ? `ענה/תה על ${r.answered} מתוך ${count}` : 'עוד לא התחיל/ה'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One player's calls, for the coach. */
export function BiddingAnswers(p: { questions: Question[]; answers: Map<string, Answer>; solutions: Map<string, Solution> }) {
  return p.questions
    .filter((q) => q.bidding)
    .map((q, i) => {
      const a = p.answers.get(q.id)
      const s = p.solutions.get(q.id)?.bidding
      return (
        <details key={q.id} className="question">
          <summary>
            יד {i + 1}: {a?.answer ? <Bid c={a.answer} /> : <span className="muted">לא נענתה</span>}
            {typeof a?.marks === 'number' && (
              <>
                {' · '}
                <bdi dir="ltr">{a.marks}/10</bdi>
              </>
            )}
          </summary>
          <BidProblem q={q.bidding!} />
          {s && <Experts s={s} call={a?.answer} whose="של השחקן" />}
        </details>
      )
    })
}
