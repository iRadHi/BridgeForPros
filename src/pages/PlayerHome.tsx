import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { check, db, isScored, scoreOf, statusOf, type Answer, type Homework, type Submission } from '../lib/api'
import Stars from '../components/Stars'

type Row = Homework & { submissions: Submission[]; tasks: { kind: string; questions: { id: string }[] }[] }

const shortDate = (d: string | null) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '')

// The player's published homeworks (RLS filters to their own).
export default function PlayerHome() {
  const me = useAuth().profile!.id
  const [rows, setRows] = useState<Row[] | null>(null)
  const [answers, setAnswers] = useState<Map<string, Answer>>(new Map())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      const mine = check(await db().from('answers').select('*').eq('player_id', me)) as Answer[]
      setAnswers(new Map(mine.map((a) => [a.question_id, a])))
      setRows(
        check(
          await db()
            .from('homeworks')
            .select('*, submissions(*), tasks(kind, questions(id))')
            .order('due_date', { ascending: false, nullsFirst: false }),
        ) as Row[],
      )
    })().catch((e) => setError(e.message))
  }, [me])

  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="center">טוען…</p>
  return (
    <section>
      <h2>השיעורים שלי</h2>
      {rows.length === 0 && <p className="empty">אין שיעורי בית כרגע</p>}
      {rows.length > 0 && (
        <div className="panel">
          {rows.map((r) => {
            const status = statusOf(r.submissions[0])
            const score = scoreOf(
              r.tasks.filter(isScored).flatMap((t) => t.questions.map((q) => q.id)),
              (qid) => answers.get(qid),
            )
            return (
              <Link key={r.id} to={`/hw/${r.id}`} className="line">
                <strong>{r.title}</strong>
                <span className="muted">{r.due_date ? `להגשה עד ${shortDate(r.due_date)}` : ''}</span>
                {score.graded > 0 && <Stars score={score} />}
                <span className={`status s-${status}`}>{status}</span>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
