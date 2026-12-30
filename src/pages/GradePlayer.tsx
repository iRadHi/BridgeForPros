import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  check,
  db,
  fmtDateTime,
  gradeLabel,
  imageUrl,
  isScored,
  loadChallengeWindow,
  loadHomework,
  loadSolutions,
  statusOf,
  type Answer,
  scoreOf,
  type Completion,
  type Grade,
  type Homework,
  type Question,
  type Solution,
  type Submission,
  type Task,
  type TaskDay,
} from '../lib/api'
import type { Profile } from '../lib/supabase'
import SolutionView from '../components/SolutionView'
import Stars from '../components/Stars'
import DayStrip from '../components/DayStrip'
import { BiddingAnswers } from '../components/BiddingTrainer'

export default function GradePlayer() {
  const { id, playerId } = useParams()

  const [hw, setHw] = useState<Homework | null>(null)
  const [player, setPlayer] = useState<Profile | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Map<string, Answer>>(new Map())
  const [completions, setCompletions] = useState<Map<string, Completion>>(new Map())
  const [solutions, setSolutions] = useState<Map<string, Solution>>(new Map())
  const [submission, setSubmission] = useState<Submission | undefined>()
  const [feedback, setFeedback] = useState('')
  const [days, setDays] = useState<TaskDay[]>([])
  const [win, setWin] = useState<{ start: string; end: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const reload = async () => {
    const data = await loadHomework(id!)
    setHw(data.hw)
    setTasks(data.tasks)
    setQuestions(data.questions)
    setPlayer(check(await db().from('profiles').select('*').eq('id', playerId!).single()) as Profile)
    const qids = data.questions.map((q) => q.id)
    const ans = qids.length
      ? (check(await db().from('answers').select('*').eq('player_id', playerId!).in('question_id', qids)) as Answer[])
      : []
    setAnswers(new Map(ans.map((a) => [a.question_id, a])))
    const tids = data.tasks.map((t) => t.id)
    const comps = tids.length
      ? (check(
          await db().from('task_completions').select('*').eq('player_id', playerId!).in('task_id', tids),
        ) as Completion[])
      : []
    setCompletions(new Map(comps.map((c) => [c.task_id, c])))
    setSolutions(await loadSolutions(qids))
    const subs = check(
      await db().from('submissions').select('*').eq('homework_id', id!).eq('player_id', playerId!),
    ) as Submission[]
    setSubmission(subs[0])
    setFeedback(subs[0]?.feedback ?? '')
    const challenges = data.tasks.filter((t) => t.target_count).map((t) => t.id)
    if (challenges.length) {
      setWin(await loadChallengeWindow(id!))
      setDays(
        check(
          await db().from('task_days').select('*').eq('player_id', playerId!).in('task_id', challenges),
        ) as TaskDay[],
      )
    }
  }

  useEffect(() => {
    reload().catch((e) => setMsg(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, playerId])

  const saveGrade = async (a: Answer, grade: Grade | null, comment: string) => {
    setMsg(null)
    try {
      check(await db().from('answers').update({ grade, grade_comment: comment }).eq('id', a.id))
      await reload()
    } catch (e) {
      setMsg('שגיאה: ' + (e as Error).message)
    }
  }

  const saveFeedback = async () => {
    setMsg(null)
    try {
      check(await db().from('submissions').upsert({ homework_id: id, player_id: playerId, feedback }))
      await reload()
      setMsg('המשוב נשמר – השחקן יראה אותו')
    } catch (e) {
      setMsg('שגיאה: ' + (e as Error).message)
    }
  }

  if (!hw || !player) return <p>{msg ?? 'טוען…'}</p>

  const graded = [...answers.values()].filter((a) => a.grade)
  const setIds = new Set(tasks.filter(isScored).map((t) => t.id))
  // Coach grade wins; the player's self-grade counts where the coach hasn't graded.
  const hwScore = scoreOf(
    questions.filter((q) => setIds.has(q.task_id)).map((q) => q.id),
    (qid) => answers.get(qid),
  )

  return (
    <section>
      <p>
        <Link to={`/hw/${id}/submissions`}>→ חזרה להגשות</Link>
      </p>
      <h2>
        {hw.title} – {player.full_name || player.username}
      </h2>
      <p className="muted">
        {statusOf(submission)}
        {submission?.submitted_at && ` · הוגש ${new Date(submission.submitted_at).toLocaleString('he-IL')}`}
        {` · נבדקו ע"י המאמן ${graded.length}/${questions.filter((q) => !q.bidding).length}`}
      </p>
      {hwScore.graded > 0 && (
        <div className="card hw-score">
          <Stars score={hwScore} label="ציון השיעור" big />
        </div>
      )}

      {tasks.map((t) => (
        <div key={t.id} className="card">
          <div className="row spread">
            <h3>{t.title}</h3>
            {isScored(t) && (
              <Stars
                score={scoreOf(
                  questions.filter((q) => q.task_id === t.id).map((q) => q.id),
                  (qid) => answers.get(qid),
                )}
              />
            )}
          </div>
          <p className="muted small">
            {completions.get(t.id)?.done
              ? `סימן ביצוע ${fmtDateTime(completions.get(t.id)!.done_at)}`
              : '⬜ לא סימן ביצוע'}
            {completions.get(t.id)?.note && ` – ${completions.get(t.id)!.note}`}
            {completions.get(t.id)?.solutions_viewed_at &&
              ` · צפה בפתרונות ${fmtDateTime(completions.get(t.id)!.solutions_viewed_at)}`}
          </p>
          {t.target_count && win && (
            <DayStrip
              start={win.start}
              end={win.end}
              marked={new Set(days.filter((d) => d.task_id === t.id).map((d) => d.day))}
              target={t.target_count}
            />
          )}
          {t.kind === 'bidding' && (
            <BiddingAnswers questions={questions.filter((q) => q.task_id === t.id)} answers={answers} solutions={solutions} />
          )}
          {t.kind === 'question_set' &&
            questions
              .filter((q) => q.task_id === t.id)
              .map((q, i) => (
                <GradeQuestion
                  key={q.id + (answers.get(q.id)?.grade ?? '')}
                  q={q}
                  n={i + 1}
                  answer={answers.get(q.id)}
                  solution={solutions.get(q.id)}
                  onSave={saveGrade}
                />
              ))}
        </div>
      ))}

      <div className="card">
        <h3>משוב כללי לשיעור</h3>
        <textarea rows={5} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
        <div className="row">
          <button onClick={saveFeedback}>שמור משוב וסמן כנבדק</button>
          {msg && <span>{msg}</span>}
        </div>
      </div>
    </section>
  )
}

function GradeQuestion(p: {
  q: Question
  n: number
  answer: Answer | undefined
  solution: Solution | undefined
  onSave: (a: Answer, grade: Grade | null, comment: string) => void
}) {
  const [comment, setComment] = useState(p.answer?.grade_comment ?? '')
  const a = p.answer

  return (
    <div className="question">
      <h4>שאלה {p.n}</h4>
      <details>
        <summary>הבעיה{p.solution ? ' והפתרון' : ''}</summary>
        {p.q.image_paths.map((path) => (
          <img key={path} src={imageUrl(path)} alt="" />
        ))}
        {p.q.prompt && <p className="pre">{p.q.prompt}</p>}
        {p.solution && <SolutionView s={p.solution} />}
      </details>
      {!a || !a.answer ? (
        <p className="muted">
          לא נענתה
          {a?.self_grade && ` · דירוג עצמי: ${gradeLabel[a.self_grade]}`}
        </p>
      ) : (
        <>
          <p className="pre answer">{a.answer}</p>
          {a.self_grade && <p className="muted small">דירוג עצמי של השחקן: {gradeLabel[a.self_grade]}</p>}
          <textarea rows={2} placeholder="הסבר לשחקן…" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="row">
            {(Object.keys(gradeLabel) as Grade[]).map((g) => (
              <button
                key={g}
                className={a.grade === g ? `grade-btn ${g} selected` : `grade-btn ${g}`}
                onClick={() => p.onSave(a, g, comment)}
              >
                {gradeLabel[g]}
              </button>
            ))}
            {a.grade && (
              <button className="secondary" onClick={() => p.onSave(a, null, comment)}>
                בטל דירוג
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
