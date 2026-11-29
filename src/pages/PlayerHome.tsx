import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { check, db, statusOf, type Homework, type Submission } from '../lib/api'

type Row = Homework & { submissions: Submission[] }

const SUITS = [
  { s: '♠', c: 'suit-b' },
  { s: '♥', c: 'suit-r' },
  { s: '♦', c: 'suit-r' },
  { s: '♣', c: 'suit-b' },
]

const shortDate = (d: string | null) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '')

// The player's published homeworks (RLS filters to their own), shown as playing cards.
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
      {rows.length === 0 && <p className="empty">♠ אין שיעורי בית כרגע ♠</p>}
      <div className="deck">
        {rows.map((r, i) => {
          const status = statusOf(r.submissions[0])
          const suit = SUITS[i % SUITS.length]
          return (
            <Link key={r.id} to={`/hw/${r.id}`} className="playing-card">
              <span className={`corner ${suit.c}`}>
                {suit.s}
                <small>{shortDate(r.due_date)}</small>
              </span>
              <h3>{r.title}</h3>
              <div className="row spread">
                <span className="muted small">{r.due_date ? `להגשה עד ${shortDate(r.due_date)}` : ''}</span>
                <span className={`status s-${status}`}>{status}</span>
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
