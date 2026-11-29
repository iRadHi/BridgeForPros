import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { check, db, deleteHomework, fmtDate, type Homework, type Submission } from '../lib/api'

type Row = Homework & { homework_players: { player_id: string }[]; submissions: Submission[] }

const load = async () =>
  check(
    await db()
      .from('homeworks')
      .select('*, homework_players(player_id), submissions(*)')
      .order('created_at', { ascending: false }),
  ) as Row[]

// Homework list. RLS limits a coach to their own homeworks; admin sees all.
export default function CoachHome() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    load()
      .then(setRows)
      .catch((e) => setError(e.message))
  }, [])

  const remove = async (hw: Row) => {
    if (!confirm(`למחוק את "${hw.title}" כולל כל התשובות של השחקנים? אי אפשר לבטל.`)) return
    try {
      await deleteHomework(hw.id)
      setRows(await load())
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (!rows) return error ? <p className="error">{error}</p> : <p className="center">טוען…</p>

  return (
    <section>
      <div className="page-head">
        <h2>שיעורי בית</h2>
        <Link className="button gold" to="/hw/new">
          + שיעור חדש
        </Link>
      </div>
      {error && <p className="error">{error}</p>}

      {rows.length === 0 ? (
        <p className="empty">♠ עוד לא נוצרו שיעורי בית ♠</p>
      ) : (
        <div className="table-card">
          <table className="data">
            <thead>
              <tr>
                <th>שיעור</th>
                <th className="hide-sm">להגשה עד</th>
                <th className="hide-sm">מצב</th>
                <th>הוגשו</th>
                <th className="actions-col" />
              </tr>
            </thead>
            <tbody>
              {rows.map((hw) => {
                const total = hw.homework_players.length
                const submitted = hw.submissions.filter((s) => s.submitted_at).length
                const checked = hw.submissions.filter((s) => s.feedback_at).length
                return (
                  <tr key={hw.id}>
                    <td>
                      <strong>{hw.title}</strong>
                      <div className="muted small show-sm">
                        {hw.published ? 'פורסם' : 'טיוטה'}
                        {hw.due_date && ` · עד ${fmtDate(hw.due_date)}`}
                      </div>
                    </td>
                    <td className="hide-sm">{fmtDate(hw.due_date)}</td>
                    <td className="hide-sm">
                      <span className={hw.published ? 'status s-נבדק' : 'status'}>
                        {hw.published ? 'פורסם' : 'טיוטה'}
                      </span>
                    </td>
                    <td>
                      <span className="count">
                        {submitted}/{total}
                      </span>
                      {checked > 0 && <div className="muted small">{checked} נבדקו</div>}
                    </td>
                    <td className="actions-col">
                      <Link to={`/hw/${hw.id}/submissions`}>הוגשו</Link>
                      <Link to={`/hw/${hw.id}/edit`}>עדכון</Link>
                      <button className="link danger-link" onClick={() => remove(hw)}>
                        מחיקה
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
