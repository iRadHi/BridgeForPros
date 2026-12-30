/** Bidding training, the coach's side: upload the file, check each hand and fix it. */
import { useState } from 'react'
import type { Question, Solution, Task } from '../lib/api'
import { bidIssues, type BidQuestion } from '../lib/bidTraining'
import { SEATS, SUITS, parseAuction, parseHolding, seatName, showAuction, vulName, type Seat, type Vul } from '../lib/board'
import { BidProblem, Experts, Ranking, Suited } from './BiddingTrainer'

export default function BiddingSection(p: {
  task: Task
  questions: Question[]
  solutions: Map<string, Solution>
  disabled: boolean
  onSaveTask: (t: Task, patch: Partial<Pick<Task, 'title' | 'instructions'>>) => void
  onDeleteTask: (t: Task) => void
  onMoveTask: (t: Task, dir: -1 | 1) => void
  canMoveUp: boolean
  canMoveDown: boolean
  onImport: (t: Task, file: File) => void
  onSaveHand: (q: Question, b: BidQuestion) => void
  onDeleteQuestion: (q: Question) => void
}) {
  const [title, setTitle] = useState(p.task.title)
  const [instructions, setInstructions] = useState(p.task.instructions)
  const [showRanking, setShowRanking] = useState(false)
  const dirty = title !== p.task.title || instructions !== p.task.instructions
  const qs = p.questions.filter((q) => q.bidding)

  return (
    <div className="card section">
      <div className="row spread">
        <span className="kind">אימון הכרזות</span>
        <span className="row">
          <button className="small" title="הזז למעלה" disabled={p.disabled || !p.canMoveUp} onClick={() => p.onMoveTask(p.task, -1)}>
            ▲
          </button>
          <button className="small" title="הזז למטה" disabled={p.disabled || !p.canMoveDown} onClick={() => p.onMoveTask(p.task, 1)}>
            ▼
          </button>
          <button className="danger small" disabled={p.disabled} onClick={() => p.onDeleteTask(p.task)}>
            מחק סעיף
          </button>
        </span>
      </div>
      <label>
        שם הסעיף
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        הנחיות לסעיף
        <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </label>
      {dirty && (
        <button disabled={p.disabled || !title} onClick={() => p.onSaveTask(p.task, { title, instructions })}>
          שמור סעיף
        </button>
      )}

      <div className="row bt-import">
        <label className="button">
          {qs.length ? 'החלפת הקובץ (HTML)' : 'העלאת קובץ הכרזות (HTML)'}
          <input
            type="file"
            accept=".html,.htm"
            hidden
            disabled={p.disabled}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) p.onImport(p.task, f)
              e.target.value = ''
            }}
          />
        </label>
        {qs.length > 0 && (
          <button className="secondary" onClick={() => setShowRanking(!showRanking)}>
            {showRanking ? 'הסתר דירוג' : 'הצג דירוג'}
          </button>
        )}
      </div>
      {showRanking && <Ranking task={p.task} count={qs.length} />}

      {qs.length > 0 && (
        <p className="muted small">
          כדאי להשוות כל יד למקור לפני הפרסום. הבדיקה מוצאת רק טעויות שרואים מהנתונים, למשל יד בלי 13 קלפים.
        </p>
      )}
      {qs.map((q, i) => (
        <Hand
          key={q.id + JSON.stringify(q.bidding)}
          n={i + 1}
          q={q}
          solution={p.solutions.get(q.id)}
          disabled={p.disabled}
          onSave={p.onSaveHand}
          onDelete={p.onDeleteQuestion}
        />
      ))}
    </div>
  )
}

function Hand(p: {
  n: number
  q: Question
  solution: Solution | undefined
  disabled: boolean
  onSave: (q: Question, b: BidQuestion) => void
  onDelete: (q: Question) => void
}) {
  const b = p.q.bidding!
  const s = p.solution?.bidding
  const [hand, setHand] = useState(b.hand.map((h) => h.replace('T', '10')))
  const [dealer, setDealer] = useState<Seat>(b.dealer)
  const [vul, setVul] = useState<Vul | ''>(b.vul ?? '')
  const [scoring, setScoring] = useState(b.scoring)
  const [auction, setAuction] = useState(showAuction(b.calls))
  const [note, setNote] = useState(b.note)
  const [error, setError] = useState<string | null>(null)
  const issues = bidIssues(b, s)

  const save = () => {
    const parsed = hand.map(parseHolding)
    const bad = parsed.findIndex((h) => h === null)
    if (bad >= 0) return setError(`${SUITS[bad]}: קלפים לא תקינים, או קלף שמופיע פעמיים`)
    const { calls, bad: token } = parseAuction(auction)
    if (token) return setError(`הכרזה לא מוכרת: ${token}`)
    setError(null)
    p.onSave(p.q, { title: b.title, hand: parsed as string[], dealer, vul: vul || null, scoring, calls, note: note.trim() })
  }

  return (
    <details className="question bt-edit">
      <summary>
        <strong>יד {p.n}</strong>{' '}
        {issues.length ? <span className="due late">דורשת תיקון</span> : <span className="muted small">לא נמצאו בעיות</span>}
      </summary>
      {issues.length > 0 && (
        <ul className="board-problems">
          {issues.map((x) => (
            <li key={x}>
              <Suited>{x}</Suited>
            </li>
          ))}
        </ul>
      )}
      <div className="bt-grid">
        <BidProblem q={b} />
        <div className="bt-form">
          {hand.map((h, i) => (
            <label key={i} className="suit-row">
              <span className={i === 1 || i === 2 ? 'suit red' : 'suit'}>{SUITS[i]}</span>
              <input value={h} onChange={(e) => setHand(hand.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          <div className="board-fields">
            <label>
              מחלק
              <select value={dealer} onChange={(e) => setDealer(e.target.value as Seat)}>
                {SEATS.map((x) => (
                  <option key={x} value={x}>
                    {seatName[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              פגיעים
              <select value={vul} onChange={(e) => setVul(e.target.value as Vul | '')}>
                <option value="">לא ידוע</option>
                {(Object.keys(vulName) as Vul[]).map((x) => (
                  <option key={x} value={x}>
                    {vulName[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              שיטת ניקוד
              <input dir="ltr" value={scoring} onChange={(e) => setScoring(e.target.value)} />
            </label>
          </div>
          <label>
            ההכרזה עד תור השחקן, החל מהמחלק
            <input dir="ltr" placeholder="1C 1D 1S P 3N P" value={auction} onChange={(e) => setAuction(e.target.value)} />
          </label>
          <label>
            הסבר להכרזות (אופציונלי)
            <input dir="auto" placeholder="1NT = 14-16" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button disabled={p.disabled} onClick={save}>
              שמור יד
            </button>
            <button className="danger" disabled={p.disabled} onClick={() => p.onDelete(p.q)}>
              מחק יד
            </button>
          </div>
        </div>
      </div>
      {s && (
        <details>
          <summary>ניקוד והסברי מומחים</summary>
          <Experts s={s} />
        </details>
      )}
    </details>
  )
}
