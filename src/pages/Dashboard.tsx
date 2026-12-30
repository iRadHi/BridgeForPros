import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  check,
  db,
  fmtDate,
  scoreOf,
  statusOf,
  type Answer,
  type Completion,
  type Homework,
  type Submission,
} from '../lib/api'
import Stars from '../components/Stars'
import ReminderButton from '../components/ReminderButton'
import type { Profile } from '../lib/supabase'

const today = () => new Date().toISOString().slice(0, 10)

/** Days from today to a due date: negative = overdue. */
const daysLeft = (due: string) => Math.round((new Date(due).getTime() - new Date(today()).getTime()) / 86400000)

function DueTag({ due, done }: { due: string | null; done?: boolean }) {
  if (!due) return <span className="muted small">ללא תאריך</span>
  if (done) return <span className="muted small">{fmtDate(due)}</span>
  const d = daysLeft(due)
  const text = d < 0 ? `באיחור ${-d} ימים` : d === 0 ? 'היום!' : d === 1 ? 'מחר' : `עוד ${d} ימים`
  return (
    <span className={d < 0 ? 'due late' : d <= 2 ? 'due soon' : 'due'}>
      {fmtDate(due)} · {text}
    </span>
  )
}

function Bar({ value, total }: { value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0
  return (
    <span className="bar" title={`${value}/${total}`}>
      <span style={{ width: pct + '%' }} />
    </span>
  )
}

function Tile({ n, label, tone }: { n: number; label: string; tone?: string }) {
  return (
    <div className={'tile ' + (tone ?? '')}>
      <strong>{n}</strong>
      <span>{label}</span>
    </div>
  )
}

export default function Dashboard() {
  const { profile } = useAuth()
  return profile!.role === 'player' ? <PlayerDashboard me={profile!} /> : <StaffDashboard me={profile!} />
}

// ---------------------------------------------------------------- player

type PRow = Homework & {
  submissions: Submission[]
  tasks: { id: string; kind: string; questions: { id: string }[] }[]
}

function PlayerDashboard({ me }: { me: Profile }) {
  const [rows, setRows] = useState<PRow[] | null>(null)
  const [done, setDone] = useState<Set<string>>(new Set())
  const [answered, setAnswered] = useState<Set<string>>(new Set())
  const [myAnswers, setMyAnswers] = useState<Map<string, Answer>>(new Map())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      const hws = check(
        await db().from('homeworks').select('*, submissions(*), tasks(id, kind, questions(id))'),
      ) as PRow[]
      const ans = check(
        await db().from('answers').select('question_id, answer, grade, self_grade').eq('player_id', me.id),
      ) as {
        question_id: string
        answer: string
      }[]
      setAnswered(new Set(ans.filter((a) => a.answer.trim()).map((a) => a.question_id)))
      setMyAnswers(new Map((ans as unknown as Answer[]).map((a) => [a.question_id, a])))
      const comps = check(
        await db().from('task_completions').select('task_id, done').eq('player_id', me.id).eq('done', true),
      ) as Pick<Completion, 'task_id' | 'done'>[]
      setDone(new Set(comps.map((c) => c.task_id)))
      setRows(hws)
    })().catch((e) => setError(e.message))
  }, [me.id])

  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="center">טוען…</p>

  // A section counts as done when ticked "ביצעתי", or for a question set when every question is answered.
  const sectionDone = (t: PRow['tasks'][number]) =>
    done.has(t.id) ||
    (t.kind === 'question_set' && t.questions.length > 0 && t.questions.every((q) => answered.has(q.id)))
  const progress = (r: PRow) => r.tasks.filter(sectionDone).length
  const finished = (r: PRow) => r.tasks.length > 0 && progress(r) === r.tasks.length
  const submitted = (r: PRow) => !!r.submissions[0]?.submitted_at
  const hwScore = (r: PRow) =>
    scoreOf(
      r.tasks.filter((t) => t.kind === 'question_set').flatMap((t) => t.questions.map((q) => q.id)),
      (qid) => myAnswers.get(qid),
    )

  // Newest homework first (by due date, as in "השיעורים שלי"; no due date goes last).
  const newestFirst = (a: PRow, b: PRow) => (b.due_date ?? '').localeCompare(a.due_date ?? '')
  // Still to do until it's both submitted and fully done (pressing "הגש" half-way doesn't finish it).
  const open = rows
    .filter((r) => !r.submissions[0]?.feedback_at && (!submitted(r) || !finished(r)))
    .sort(newestFirst)
  const waiting = rows.filter((r) => !r.submissions[0]?.feedback_at && submitted(r) && finished(r)).sort(newestFirst)
  const checked = rows
    .filter((r) => r.submissions[0]?.feedback_at)
    .sort((a, b) => b.submissions[0].feedback_at!.localeCompare(a.submissions[0].feedback_at!))
  const late = open.filter((r) => r.due_date && daysLeft(r.due_date) < 0).length

  const [next, ...later] = open
  // Rated lessons, oldest first.
  const rated = [...waiting, ...checked]
    .filter((r) => hwScore(r).complete && r.due_date)
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
    .slice(-8)
    .map((r) => ({ label: fmtDate(r.due_date).replace(/[./]\d{4}$/, ''), value: hwScore(r).stars, title: r.title }))

  return (
    <section className="dash">
      <h2 className="sr-only">לוח בקרה</h2>
      <div className="panel next">
        <h3>השיעור הבא</h3>
        {next ? (
          <>
            <Link to={`/hw/${next.id}`} className="next-title">
              {next.title}
            </Link>
            <p>
              {next.due_date && <DueTag due={next.due_date} />}
              <span className="muted">
                {progress(next)} מתוך {next.tasks.length} סעיפים בוצעו
                {submitted(next) && ' · הוגש חלקית'}
              </span>
            </p>
            <Bar value={progress(next)} total={next.tasks.length} />
            <div className="row">
              <Link to={`/hw/${next.id}`} className="button gold">
                {progress(next) ? 'המשך השיעור' : 'התחלת השיעור'}
              </Link>
              <ReminderButton id={next.id} title={next.title} due={next.due_date} />
            </div>
          </>
        ) : (
          <p className="next-title">אין שיעורים פתוחים. כל הכבוד!</p>
        )}
      </div>
      <div className="panel numbers">
        <Tile n={open.length} label="פתוחים לביצוע" tone={open.length ? 't-gold' : ''} />
        <Tile n={late} label="באיחור" tone={late ? 't-red' : ''} />
        <Tile n={waiting.length} label="ממתינים לבדיקה" />
        <Tile n={checked.length} label="נבדקו" />
      </div>

      <div className="dash-main">
        {later.length > 0 && (
          <div className="panel">
            <h3>עוד לביצוע</h3>
            {later.map((r) => (
              <Link key={r.id} to={`/hw/${r.id}`} className="line">
                <strong>{r.title}</strong>
                <DueTag due={r.due_date} />
                <span className="muted">
                  {progress(r)}/{r.tasks.length}
                </span>
              </Link>
            ))}
          </div>
        )}
        {waiting.length > 0 && (
          <div className="panel">
            <h3>הוגשו, ממתינים לבדיקה</h3>
            {waiting.map((r) => (
              <Link key={r.id} to={`/hw/${r.id}`} className="line">
                <strong>{r.title}</strong>
                <Stars score={hwScore(r)} />
              </Link>
            ))}
          </div>
        )}
        {checked.length > 0 && (
          <div className="panel">
            <h3>משוב אחרון</h3>
            {checked.slice(0, 5).map((r) => (
              <Link key={r.id} to={`/hw/${r.id}`} className="line">
                <strong>{r.title}</strong>
                <span className={`status s-${statusOf(r.submissions[0])}`}>
                  נבדק {fmtDate(r.submissions[0].feedback_at)}
                </span>
                <Stars score={hwScore(r)} />
              </Link>
            ))}
          </div>
        )}
      </div>
      {rated.length > 1 && (
        <div className="panel">
          <h3>הדירוג לאורך זמן</h3>
          <RatingChart points={rated} />
        </div>
      )}
    </section>
  )
}

/** Stars per lesson, oldest on the right (as Hebrew reads). */
function RatingChart({ points }: { points: { label: string; value: number; title: string }[] }) {
  const low = Math.min(3, Math.floor(Math.min(...points.map((p) => p.value))))
  const ticks = Array.from({ length: 6 - low }, (_, i) => low + i)
  const x = (i: number) => 300 - (i * 270) / (points.length - 1)
  const y = (v: number) => 16 + ((5 - v) / (5 - low)) * 112
  return (
    <svg className="rating-chart" viewBox="0 0 340 170" role="img" aria-label={points.map((p) => `${p.title}: ${p.value}`).join(', ')}>
      {ticks.map((t) => (
        <g key={t}>
          <path d={`M16 ${y(t)}H316`} className="grid" />
          <text x="332" y={y(t) + 4}>
            {t}
          </text>
        </g>
      ))}
      <path d={'M' + points.map((p, i) => `${x(i)} ${y(p.value)}`).join('L')} className="trend" />
      {points.map((p, i) => (
        <g key={i}>
          <title>{`${p.title}: ${p.value}`}</title>
          <circle cx={x(i)} cy={y(p.value)} r="14" fill="transparent" />
          <circle cx={x(i)} cy={y(p.value)} r="4.5" className="point" />
          {(points.length < 7 || i % 2 === 0) && (
            <text x={x(i)} y="160">
              {p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  )
}

// ---------------------------------------------------------------- coach / admin

type SRow = Homework & {
  created_at: string
  homework_players: { player_id: string }[]
  submissions: Submission[]
  tasks: { kind: string; questions: { id: string }[] }[]
}

function StaffDashboard({ me }: { me: Profile }) {
  const [rows, setRows] = useState<SRow[] | null>(null)
  const [players, setPlayers] = useState<Profile[]>([])
  const [answers, setAnswers] = useState<Answer[]>([])
  const [openPlayer, setOpenPlayer] = useState<string | null>(null)
  const [coachCount, setCoachCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const isAdmin = me.role === 'admin'

  useEffect(() => {
    ;(async () => {
      const hws = check(
        await db()
          .from('homeworks')
          .select('*, homework_players(player_id), submissions(*), tasks(kind, questions(id))'),
      ) as SRow[]
      // RLS: only answers of players this coach can see.
      setAnswers(
        check(await db().from('answers').select('question_id, player_id, grade, self_grade')) as Answer[],
      )
      // RLS: a coach sees their own players, admin sees everyone.
      const people = check(await db().from('profiles').select('*').neq('role', 'admin').order('full_name')) as Profile[]
      setPlayers(people.filter((p) => p.role === 'player'))
      setCoachCount(people.filter((p) => p.role === 'coach').length)
      setRows(hws)
    })().catch((e) => setError(e.message))
  }, [])

  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="center">טוען…</p>

  const published = rows.filter((r) => r.published)
  const active = published
    .filter((r) => !r.due_date || daysLeft(r.due_date) >= -7)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const toCheck = published.flatMap((r) => r.submissions.filter((s) => s.submitted_at && !s.feedback_at))
  const drafts = rows.length - published.length

  const playerStats = players.map((p) => {
    const assigned = published.filter((r) => r.homework_players.some((hp) => hp.player_id === p.id))
    const sub = (r: SRow) => r.submissions.find((s) => s.player_id === p.id)
    const submitted = assigned.filter((r) => sub(r)?.submitted_at).length
    const late = assigned.filter((r) => !sub(r)?.submitted_at && r.due_date && daysLeft(r.due_date) < 0).length
    return { p, lessons: assigned, assigned: assigned.length, submitted, late }
  })
  const newestFirst = (list: SRow[]) => [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const lessonScore = (r: SRow, playerId: string) =>
    scoreOf(
      r.tasks.filter((t) => t.kind === 'question_set').flatMap((t) => t.questions.map((q) => q.id)),
      (qid) => answers.find((a) => a.question_id === qid && a.player_id === playerId),
    )

  return (
    <section>
      <div className="page-head">
        <h2>לוח בקרה</h2>
        <Link className="button gold" to="/hw/new">
          + שיעור חדש
        </Link>
      </div>
      <div className="panel numbers wide">
        <Tile n={active.length} label="שיעורים פעילים" tone="t-gold" />
        <Tile n={toCheck.length} label="ממתינים לבדיקה" tone={toCheck.length ? 't-red' : ''} />
        <Tile n={players.length} label="שחקנים" tone="t-green" />
        {isAdmin ? <Tile n={coachCount} label="מאמנים" /> : <Tile n={drafts} label="טיוטות" />}
      </div>

      <h3 className="dash-sub">שיעורים פעילים</h3>
      {active.length === 0 ? (
        <p className="empty">אין שיעורים פעילים</p>
      ) : (
        <div className="table-card">
          <table className="data">
            <thead>
              <tr>
                <th>שיעור</th>
                <th className="hide-sm">להגשה עד</th>
                <th>הגישו</th>
                <th>לבדיקה</th>
              </tr>
            </thead>
            <tbody>
              {active.map((r) => {
                const total = r.homework_players.length
                const submitted = r.submissions.filter((s) => s.submitted_at).length
                const pending = r.submissions.filter((s) => s.submitted_at && !s.feedback_at).length
                return (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/hw/${r.id}/submissions`}>
                        <strong>{r.title}</strong>
                      </Link>
                      <div className="show-sm">
                        <DueTag due={r.due_date} done={submitted === total} />
                      </div>
                    </td>
                    <td className="hide-sm">
                      <DueTag due={r.due_date} done={submitted === total} />
                    </td>
                    <td>
                      <div className="progress-cell">
                        <Bar value={submitted} total={total} />
                        <span className="count">
                          {submitted}/{total}
                        </span>
                      </div>
                    </td>
                    <td>{pending ? <span className="due late">{pending}</span> : <span className="muted">—</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="dash-sub">שחקנים</h3>
      {playerStats.length === 0 ? (
        <p className="empty">אין שחקנים</p>
      ) : (
        <div className="table-card">
          <table className="data">
            <thead>
              <tr>
                <th>שחקן</th>
                <th>הגיש</th>
                <th>באיחור</th>
              </tr>
            </thead>
            <tbody>
              {playerStats.map(({ p, lessons, assigned, submitted, late }) => {
                const isOpen = openPlayer === p.id
                return (
                  <Fragment key={p.id}>
                    <tr className="player-row" onClick={() => setOpenPlayer(isOpen ? null : p.id)}>
                      <td>
                        <span className="expander">{isOpen ? '▾' : '◂'}</span>
                        <strong>{p.full_name || p.username}</strong>
                      </td>
                      <td>
                        <div className="progress-cell">
                          <Bar value={submitted} total={assigned} />
                          <span className="count">
                            {submitted}/{assigned}
                          </span>
                        </div>
                      </td>
                      <td>{late ? <span className="due late">{late}</span> : <span className="muted">—</span>}</td>
                    </tr>
                    {isOpen && (
                      <tr className="player-lessons">
                        <td colSpan={3}>
                          {lessons.length === 0 ? (
                            <span className="muted small">לא שויכו שיעורים</span>
                          ) : (
                            newestFirst(lessons).map((r) => {
                              const score = lessonScore(r, p.id)
                              return (
                                <Link key={r.id} to={`/hw/${r.id}/grade/${p.id}`} className="player-lesson">
                                  <span>{r.title}</span>
                                  {score.total ? <Stars score={score} /> : <span className="muted small">—</span>}
                                </Link>
                              )
                            })
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
