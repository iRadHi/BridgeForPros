import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { check, db, statusOf, type Homework, type Submission } from '../lib/api'

type Row = Homework & { submissions: Submission[] }

const shortDate = (d: string | null) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '')

// The player's published homeworks (RLS filters to their own).
export default function PlayerHome() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      setRows(
        check(
          await db()
            .from('homeworks')
            .select('*, submissions(*)')
            .order('due_date', { ascending: false, nullsFirst: false }),
        ) as Row[],
      )
    })().catch((e) => setError(e.message))
  }, [])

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
            return (
              <Link key={r.id} to={`/hw/${r.id}`} className="line">
                <strong>{r.title}</strong>
                <span className="muted">{r.due_date ? `להגשה עד ${shortDate(r.due_date)}` : ''}</span>
                <span className={`status s-${status}`}>{status}</span>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
