import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  check,
  db,
  fmtDateTime,
  gradeLabel,
  isScored,
  loadChallengeWindow,
  loadHomework,
  statusOf,
  type Answer,
  scoreOf,
  type Completion,
  type Homework,
  type Question,
  type Submission,
  type Task,
  type TaskDay,
} from '../lib/api'
import type { Profile } from '../lib/supabase'
import Stars from '../components/Stars'
import DayStrip from '../components/DayStrip'
import { showCall } from '../lib/board'

interface Data {
  hw: Homework
  tasks: Task[]
  questions: Question[]
  players: Profile[]
  answers: Answer[]
  completions: Completion[]
  submissions: Submission[]
  taskDays: TaskDay[]
  win: { start: string; end: string } | null
}

async function load(id: string): Promise<Data> {
  const { hw, tasks, questions } = await loadHomework(id)
  const hp = check(await db().from('homework_players').select('profiles(*)').eq('homework_id', id)) as unknown as {
    profiles: Profile
  }[]
  const qids = questions.map((q) => q.id)
  const tids = tasks.map((t) => t.id)
  const answers = qids.length ? (check(await db().from('answers').select('*').in('question_id', qids)) as Answer[]) : []
  const completions = tids.length
    ? (check(await db().from('task_completions').select('*').in('task_id', tids)) as Completion[])
    : []
  const submissions = check(await db().from('submissions').select('*').eq('homework_id', id)) as Submission[]
  const players = hp.map((r) => r.profiles).sort((a, b) => a.full_name.localeCompare(b.full_name, 'he'))
  const challenges = tasks.filter((t) => t.target_count).map((t) => t.id)
  const taskDays = challenges.length
    ? (check(await db().from('task_days').select('*').in('task_id', challenges)) as TaskDay[])
    : []
  const win = challenges.length ? await loadChallengeWindow(id) : null
  return { hw, tasks, questions, players, answers, completions, submissions, taskDays, win }
}

/** All assigned players of one homework: status, sections done, and their answers. */
export default function Submissions() {
  const { id } = useParams()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    load(id!)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [id])

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="center">טוען…</p>
  const { hw, tasks, questions, players, answers, completions, submissions, taskDays, win } = data

  return (
    <section>
      <p>
        <Link to="/hw">→ כל השיעורים</Link>
      </p>
      <div className="page-head">
        <h2>{hw.title} · הגשות</h2>
        <Link className="button secondary-light" to={`/hw/${hw.id}/edit`}>
          עדכון השיעור
        </Link>
      </div>
      {players.length === 0 && <p className="empty">לא שויכו שחקנים לשיעור</p>}

      {players.map((p) => {
        const sub = submissions.find((s) => s.player_id === p.id)
        const status = statusOf(sub)
        const mine = answers.filter((a) => a.player_id === p.id)
        const answerOf = (qid: string) => mine.find((a) => a.question_id === qid)
        const setIds = new Set(tasks.filter(isScored).map((t) => t.id))
        const hwScore = scoreOf(
          questions.filter((q) => setIds.has(q.task_id)).map((q) => q.id),
          answerOf,
        )
        const doneCount = tasks.filter((t) =>
          completions.some((c) => c.task_id === t.id && c.player_id === p.id && c.done),
        ).length
        const daysOf = (taskId: string) =>
          new Set(taskDays.filter((d) => d.task_id === taskId && d.player_id === p.id).map((d) => d.day))

        return (
          <div key={p.id} className="card player-sub">
            <div className="row spread">
              <div>
                <h3>{p.full_name || p.username}</h3>
                <div className="muted small">
                  {sub?.submitted_at ? `הוגש ${fmtDateTime(sub.submitted_at)}` : 'עוד לא הוגש'}
                  {` · סעיפים שבוצעו ${doneCount}/${tasks.length}`}
                  {questions.length > 0 && ` · נענו ${mine.filter((a) => a.answer).length}/${questions.length}`}
                  {tasks
                    .filter((t) => t.target_count)
                    .map((t) => ` · ${t.title}: ${daysOf(t.id).size}/${t.target_count} ימים`)
                    .join('')}
                </div>
                {hwScore.graded > 0 && <Stars score={hwScore} label="ציון" />}
              </div>
              <div className="row">
                <span className={`status s-${status}`}>{status}</span>
                <Link className="button small" to={`/hw/${hw.id}/grade/${p.id}`}>
                  בדיקה
                </Link>
              </div>
            </div>

            <details>
              <summary>תשובות</summary>
              {tasks.map((t) => {
                const c = completions.find((x) => x.task_id === t.id && x.player_id === p.id)
                const qs = questions.filter((q) => q.task_id === t.id)
                return (
                  <div key={t.id} className="sub-section">
                    <h4>
                      {t.title}{' '}
                      <span className={c?.done ? 'done-tag yes' : 'done-tag'}>
                        {c?.done ? `✓ בוצע ${fmtDateTime(c.done_at)}` : 'לא סומן'}
                      </span>{' '}
                      {isScored(t) && (
                        <Stars
                          score={scoreOf(
                            qs.map((q) => q.id),
                            answerOf,
                          )}
                        />
                      )}
                    </h4>
                    {t.target_count && win && (
                      <div className="small">
                        <DayStrip start={win.start} end={win.end} marked={daysOf(t.id)} target={t.target_count} />
                      </div>
                    )}
                    {c?.note && <p className="muted small">הערה: {c.note}</p>}
                    {qs.map((q, i) => {
                      const a = mine.find((x) => x.question_id === q.id)
                      return (
                        <div key={q.id} className="answer-line">
                          <span className="q-badge">{i + 1}</span>
                          <span className={a?.answer ? 'pre' : 'muted'}>{(t.kind === 'bidding' && a?.answer ? <bdi dir="ltr">{showCall(a.answer)}</bdi> : a?.answer) || 'לא נענתה'}</span>
                          {typeof a?.marks === 'number' && <span className="muted small">{a.marks}/10</span>}
                          {a?.grade && <span className={`grade-tag ${a.grade}`}>{gradeLabel[a.grade]}</span>}
                          {a?.self_grade && !a.grade && (
                            <span className="muted small">דירוג עצמי: {gradeLabel[a.self_grade]}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </details>
          </div>
        )
      })}
    </section>
  )
}
