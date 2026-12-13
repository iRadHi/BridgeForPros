import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { check, db, deleteHomework, fmtDate, playerName, type BoardFix, type Homework, type Submission } from '../lib/api'

type Row = Homework & { homework_players: { player_id: string }[]; submissions: Submission[] }

const load = async () =>
  check(
    await db()
      .from('homeworks')
      .select('*, homework_players(player_id), submissions(*)')
      .order('created_at', { ascending: false }),
  ) as Row[]

type Fix = BoardFix & { questions: { tasks: { homework_id: string } | null } | null }

/** Players' board reports the coach hasn't checked yet, by homework. */
const loadFixes = async () => {
  const { data, error } = await db()
    .from('board_fixes')
    .select('*, profiles(full_name, username), questions(tasks(homework_id))')
    .is('reviewed_at', null)
    .order('created_at')
  // Before migration 022 the table doesn't exist: no reports.
  if (error) console.warn('board_fixes:', error.message)
  const byHw = new Map<string, Fix[]>()
  for (const f of (data ?? []) as Fix[]) {
    const hw = f.questions?.tasks?.homework_id
    if (hw) byHw.set(hw, [...(byHw.get(hw) ?? []), f])
  }
  return byHw
}

// Homework list. RLS limits a coach to their own homeworks; admin sees all.
export default function CoachHome() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fixes, setFixes] = useState<Map<string, Fix[]>>(new Map())

  useEffect(() => {
    load()
      .then(setRows)
      .catch((e) => setError(e.message))
    loadFixes().then(setFixes)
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
                const hwFixes = fixes.get(hw.id) ?? []
                const names = [...new Set(hwFixes.map(playerName))].join(', ')
                return (
                  <tr key={hw.id}>
                    <td>
                      <strong>{hw.title}</strong>
                      {hwFixes.length > 0 && (
                        <div>
                          <Link className="fix-flag" to={`/hw/${hw.id}/edit`}>
                            🛠 {names} {hwFixes.some((f) => f.after) ? 'תיקן/ה' : 'דיווח/ה על'}{' '}
                            {hwFixes.length === 1 ? 'בורד' : `${hwFixes.length} בורדים`} – לבדיקה
                          </Link>
                        </div>
                      )}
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
