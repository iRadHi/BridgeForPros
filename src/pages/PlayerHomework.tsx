import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  check,
  db,
  gradeLabel,
  imageUrl,
  loadHomework,
  loadSolutions,
  statusOf,
  type Answer,
  type Completion,
  fmtDateTime,
  type Homework,
  type Question,
  type Solution,
  type Submission,
  type Task,
} from '../lib/api'
import SolutionView from '../components/SolutionView'

export default function PlayerHomework() {
  const { id } = useParams()
  const { profile } = useAuth()
  const me = profile!.id

  const [hw, setHw] = useState<Homework | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Map<string, Answer>>(new Map())
  const [drafts, setDrafts] = useState<Map<string, string>>(new Map())
  const [completions, setCompletions] = useState<Map<string, Completion>>(new Map())
  const [solutions, setSolutions] = useState<Map<string, Solution>>(new Map())
  // SETs whose solutions the coach entered (the solutions themselves stay hidden until revealed).
  const [withSolutions, setWithSolutions] = useState<Set<string>>(new Set())
  const [submission, setSubmission] = useState<Submission | undefined>()
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Sections start collapsed; the player opens the one they're working on.
  const [openTasks, setOpenTasks] = useState<Set<string>>(new Set())
  const toggleOpen = (taskId: string) => {
    const next = new Set(openTasks)
    if (next.has(taskId)) next.delete(taskId)
    else next.add(taskId)
    setOpenTasks(next)
  }

  const reload = async () => {
    const data = await loadHomework(id!)
    setHw(data.hw)
    setTasks(data.tasks)
    setQuestions(data.questions)
    const qids = data.questions.map((q) => q.id)
    const ans = qids.length
      ? (check(await db().from('answers').select('*').eq('player_id', me).in('question_id', qids)) as Answer[])
      : []
    setAnswers(new Map(ans.map((a) => [a.question_id, a])))
    setDrafts(new Map(ans.map((a) => [a.question_id, a.answer])))
    const tids = data.tasks.map((t) => t.id)
    const comps = tids.length
      ? (check(await db().from('task_completions').select('*').eq('player_id', me).in('task_id', tids)) as Completion[])
      : []
    setCompletions(new Map(comps.map((c) => [c.task_id, c])))
    setSolutions(await loadSolutions(qids))
    setWithSolutions(new Set(check(await db().rpc('tasks_with_solutions', { hw: id })) as string[]))
    const subs = check(
      await db().from('submissions').select('*').eq('homework_id', id!).eq('player_id', me),
    ) as Submission[]
    setSubmission(subs[0])
  }

  useEffect(() => {
    reload().catch((e) => setMsg(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const locked = (taskId: string) => !!completions.get(taskId)?.solutions_viewed_at

  /** Write changed answers and completion notes (skipping SETs locked after seeing solutions). */
  const persist = async () => {
    const rows = questions
      .filter((q) => !locked(q.task_id) && !answers.get(q.id)?.grade && drafts.has(q.id))
      .filter((q) => drafts.get(q.id) !== (answers.get(q.id)?.answer ?? ''))
      .map((q) => ({
        question_id: q.id,
        player_id: me,
        answer: drafts.get(q.id) ?? '',
      }))
    if (rows.length) check(await db().from('answers').upsert(rows, { onConflict: 'question_id,player_id' }))
    const comps = [...completions.values()]
      .filter((c) => !c.solutions_viewed_at)
      .map(({ task_id, done, note, done_at }) => ({
        task_id,
        player_id: me,
        done,
        note,
        done_at,
      }))
    if (comps.length) check(await db().from('task_completions').upsert(comps))
  }

  const save = async (submit: boolean) => {
    setBusy(true)
    setMsg(null)
    try {
      await persist()
      if (submit) {
        check(
          await db().from('submissions').upsert({
            homework_id: id,
            player_id: me,
            submitted_at: new Date().toISOString(),
          }),
        )
      }
      await reload()
      setMsg(submit ? 'הוגש! אפשר להמשיך לערוך עד שהמאמן בודק.' : 'נשמר')
    } catch (e) {
      setMsg('שגיאה: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const setCompletion = (taskId: string, patch: Partial<Completion>) => {
    const cur = completions.get(taskId) ?? {
      task_id: taskId,
      player_id: me,
      done: false,
      note: '',
      done_at: null,
      solutions_viewed_at: null,
    }
    const next = { ...cur, ...patch }
    setCompletions(new Map(completions).set(taskId, next))
    return next
  }

  // "Done" is saved immediately so the time it was marked is recorded.
  const toggleDone = async (taskId: string, done: boolean) => {
    const c = setCompletion(taskId, {
      done,
      done_at: done ? new Date().toISOString() : null,
    })
    const { error } = await db().from('task_completions').upsert(c)
    if (error) setMsg('שגיאה: ' + error.message)
  }

  // Opening the solutions saves the player's answers first, then locks that SET for good.
  const revealSolutions = async (t: Task) => {
    if (!confirm(`לראות את הפתרונות של "${t.title}"?\nאחרי זה לא תוכל לשנות את התשובות ב-SET הזה.`)) return
    setBusy(true)
    setMsg(null)
    try {
      await persist()
      const c = completions.get(t.id)!
      check(
        await db().from('task_completions').upsert({
          task_id: t.id,
          player_id: me,
          done: true,
          note: c.note,
          done_at: c.done_at,
          solutions_viewed_at: new Date().toISOString(),
        }),
      )
      await reload()
    } catch (e) {
      setMsg('שגיאה: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!hw) return <p>{msg ?? 'טוען…'}</p>

  return (
    <section>
      <p>
        <Link to="/hw">→ כל השיעורים</Link>
      </p>
      <h2>{hw.title}</h2>
      <p className="muted">
        {statusOf(submission)}
        {hw.due_date && ` · להגשה עד ${hw.due_date}`}
      </p>
      {hw.instructions && <p className="pre card">{hw.instructions}</p>}

      {submission?.feedback && (
        <div className="card feedback">
          <h3>משוב המאמן</h3>
          <p className="pre">{submission.feedback}</p>
        </div>
      )}

      {tasks.map((t) => {
        const qs = questions.filter((q) => q.task_id === t.id)
        const answered = qs.filter((q) => (drafts.get(q.id) ?? '').trim()).length
        const isOpen = openTasks.has(t.id)
        const done = completions.get(t.id)?.done
        const isLocked = locked(t.id)
        return (
          <div key={t.id} className={isOpen ? 'card section-acc open' : 'card section-acc'}>
            <button type="button" className="acc-head" aria-expanded={isOpen} onClick={() => toggleOpen(t.id)}>
              <span className={done ? 'acc-check on' : 'acc-check'}>{done ? '✓' : ''}</span>
              <span className="acc-title">
                <strong>{t.title}</strong>
                <span className="muted small">
                  {t.kind === 'question_set' ? `${answered}/${qs.length} שאלות נענו` : 'מטלה'}
                  {done ? ' · בוצע' : ''}
                  {isLocked ? ' · 👁 פתרונות' : ''}
                </span>
              </span>
              <span className="acc-chev" aria-hidden>
                ‹
              </span>
            </button>
            {isOpen && (
              <div className="acc-body">
                {t.instructions && <p className="pre muted">{t.instructions}</p>}
                {t.url && (
                  <a className="button secondary small" href={t.url} target="_blank" rel="noreferrer">
                    פתח קישור ↗
                  </a>
                )}
                {t.kind === 'question_set' &&
                  qs.map((q, i) => {
                    const a = answers.get(q.id)
                    const solution = solutions.get(q.id)
                    return (
                      <div key={q.id} className="question">
                        <h4>שאלה {i + 1}</h4>
                        {q.image_paths.map((p) => (
                          <img key={p} src={imageUrl(p)} alt="" />
                        ))}
                        {q.prompt && <p className="pre">{q.prompt}</p>}
                        <textarea
                          rows={3}
                          placeholder="התשובה שלך…"
                          value={drafts.get(q.id) ?? ''}
                          disabled={!!a?.grade || isLocked}
                          onChange={(e) => setDrafts(new Map(drafts).set(q.id, e.target.value))}
                        />
                        {a?.grade && (
                          <div className={`grade ${a.grade}`}>
                            <strong>{gradeLabel[a.grade]}</strong>
                            {a.grade_comment && <p className="pre">{a.grade_comment}</p>}
                          </div>
                        )}
                        {solution && (
                          <details className="solution-box" open={isLocked}>
                            <summary>פתרון</summary>
                            <SolutionView s={solution} />
                          </details>
                        )}
                      </div>
                    )
                  })}
                <DoneBox
                  c={completions.get(t.id)}
                  locked={isLocked}
                  onToggle={(done) => toggleDone(t.id, done)}
                  onNote={(note) => setCompletion(t.id, { note })}
                />
                {t.kind === 'question_set' && withSolutions.has(t.id) && !isLocked && (
                  <div className="reveal-box">
                    {done ? (
                      <button className="gold" disabled={busy} onClick={() => revealSolutions(t)}>
                        👁 הצג פתרונות
                      </button>
                    ) : (
                      <span className="muted small">סמן "ביצעתי" כדי לראות את הפתרונות</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}

      <div className="sticky-actions">
        {msg && <span>{msg}</span>}
        <button className="secondary" disabled={busy} onClick={() => save(false)}>
          שמור טיוטה
        </button>
        <button disabled={busy} onClick={() => save(true)}>
          {submission?.submitted_at ? 'שמור והגש שוב' : 'הגש'}
        </button>
      </div>
    </section>
  )
}

function DoneBox({
  c,
  locked,
  onToggle,
  onNote,
}: {
  c: Completion | undefined
  locked: boolean
  onToggle: (done: boolean) => void
  onNote: (note: string) => void
}) {
  return (
    <div className={c?.done ? 'done-box on' : 'done-box'}>
      <label className="inline">
        <input
          type="checkbox"
          checked={c?.done ?? false}
          disabled={locked}
          onChange={(e) => onToggle(e.target.checked)}
        />
        ביצעתי את הסעיף
      </label>
      {c?.done && c.done_at && <span className="muted small">סומן {fmtDateTime(c.done_at)}</span>}
      <input
        placeholder="הערה (אופציונלי)"
        value={c?.note ?? ''}
        disabled={locked}
        onChange={(e) => onNote(e.target.value)}
      />
    </div>
  )
}
