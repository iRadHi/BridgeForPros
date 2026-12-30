import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  check,
  db,
  gradeLabel,
  imageUrl,
  isScored,
  loadChallengeWindow,
  loadHomework,
  loadSolutions,
  statusOf,
  type Answer,
  type Grade,
  scoreOf,
  type Completion,
  fmtDate,
  fmtDateTime,
  type Homework,
  type Question,
  type Solution,
  type Submission,
  type Task,
  type TaskDay,
} from '../lib/api'
import SolutionView from '../components/SolutionView'
import PlayerBoard from '../components/PlayerBoard'
import Stars from '../components/Stars'
import ReminderButton from '../components/ReminderButton'
import DayStrip from '../components/DayStrip'
import BiddingTrainer from '../components/BiddingTrainer'
import { Snd } from '../lib/sound'
import { withPlayText } from '../lib/play'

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
  // Daily challenges: days the player marked, per task, and the range of days offered.
  const [days, setDays] = useState<Map<string, Set<string>>>(new Map())
  const [win, setWin] = useState<{ start: string; end: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Sections start collapsed; the player opens the one they're working on (or came for, from the dashboard).
  const { state: from } = useLocation() as { state: { open?: string } | null }
  const [openTasks, setOpenTasks] = useState<Set<string>>(new Set(from?.open ? [from.open] : []))
  const toggleOpen = (taskId: string) => {
    const next = new Set(openTasks)
    if (next.has(taskId)) next.delete(taskId)
    else next.add(taskId)
    setOpenTasks(next)
  }

  // ---- Never lose typing: phones often unload a background tab and reload it on return. ----
  // Every keystroke is backed up on the device, and answers autosave to the server shortly after
  // typing stops and immediately when the tab is hidden.
  const backupKey = (qid: string) => `bh-draft:${me}:${qid}`
  const [autoState, setAutoState] = useState<'' | 'saving' | 'saved' | 'error'>('')
  const autoTimer = useRef<number | undefined>(undefined)
  const latest = useRef({ questions, answers, drafts, completions })
  latest.current = { questions, answers, drafts, completions }

  const autosave = async () => {
    window.clearTimeout(autoTimer.current)
    const { questions, answers, drafts, completions } = latest.current
    const rows = questions
      .filter((q) => {
        const a = answers.get(q.id)
        return !completions.get(q.task_id)?.solutions_viewed_at && !a?.solution_viewed_at && !a?.grade && drafts.has(q.id)
      })
      .filter((q) => drafts.get(q.id) !== (answers.get(q.id)?.answer ?? ''))
      .map((q) => ({ question_id: q.id, player_id: me, answer: drafts.get(q.id) ?? '' }))
    if (!rows.length) return
    setAutoState('saving')
    const { data, error } = await db().from('answers').upsert(rows, { onConflict: 'question_id,player_id' }).select('*')
    if (error) return setAutoState('error')
    const saved = data as Answer[]
    setAnswers((prev) => {
      const next = new Map(prev)
      for (const a of saved) next.set(a.question_id, a)
      return next
    })
    // Drop the device backup only if nothing was typed since this save started.
    for (const a of saved)
      if (localStorage.getItem(backupKey(a.question_id)) === a.answer) localStorage.removeItem(backupKey(a.question_id))
    setAutoState('saved')
  }

  const typeAnswer = (qid: string, value: string) => {
    setDrafts((prev) => new Map(prev).set(qid, value))
    localStorage.setItem(backupKey(qid), value)
    setAutoState('')
    setMsg(null)
    window.clearTimeout(autoTimer.current)
    autoTimer.current = window.setTimeout(autosave, 1500)
  }

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') autosave()
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', autosave)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', autosave)
      window.clearTimeout(autoTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
    const tids = data.tasks.map((t) => t.id)
    const comps = tids.length
      ? (check(await db().from('task_completions').select('*').eq('player_id', me).in('task_id', tids)) as Completion[])
      : []
    setCompletions(new Map(comps.map((c) => [c.task_id, c])))
    // Restore typing that never reached the server (e.g. the phone reloaded the tab).
    const nextDrafts = new Map(ans.map((a) => [a.question_id, a.answer]))
    const lockedTasks = new Set(comps.filter((c) => c.solutions_viewed_at).map((c) => c.task_id))
    let restored = false
    for (const q of data.questions) {
      const backup = localStorage.getItem(backupKey(q.id))
      if (backup === null) continue
      const server = ans.find((a) => a.question_id === q.id)
      if (backup === (server?.answer ?? '') || server?.grade || server?.solution_viewed_at || lockedTasks.has(q.task_id)) {
        localStorage.removeItem(backupKey(q.id))
      } else {
        nextDrafts.set(q.id, backup)
        restored = true
      }
    }
    setDrafts(nextDrafts)
    if (restored) {
      window.clearTimeout(autoTimer.current)
      autoTimer.current = window.setTimeout(autosave, 500)
    }
    setSolutions(await loadSolutions(qids))
    setWithSolutions(new Set(check(await db().rpc('tasks_with_solutions', { hw: id })) as string[]))
    const subs = check(
      await db().from('submissions').select('*').eq('homework_id', id!).eq('player_id', me),
    ) as Submission[]
    setSubmission(subs[0])
    if (data.tasks.some((t) => t.target_count)) {
      setWin(await loadChallengeWindow(id!))
      const marks = check(
        await db().from('task_days').select('*').eq('player_id', me).in('task_id', tids),
      ) as TaskDay[]
      const byTask = new Map<string, Set<string>>()
      for (const m of marks) byTask.set(m.task_id, (byTask.get(m.task_id) ?? new Set()).add(m.day))
      setDays(byTask)
    }
  }

  useEffect(() => {
    reload().catch((e) => setMsg(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const locked = (taskId: string) => !!completions.get(taskId)?.solutions_viewed_at
  /** The question's solution was opened (whole SET or just this question): the answer is final. */
  const qLocked = (q: Question) => locked(q.task_id) || !!answers.get(q.id)?.solution_viewed_at

  /** Write changed answers and completion notes (skipping SETs locked after seeing solutions). */
  const persist = async () => {
    const rows = questions
      .filter((q) => !qLocked(q) && !answers.get(q.id)?.grade && drafts.has(q.id))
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
            // The first time counts (on time or late): submitting again only saves changes.
            submitted_at: submission?.submitted_at ?? new Date().toISOString(),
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

  // Daily challenge: mark/unmark a day. The task counts as done once the target is reached.
  const toggleDay = async (t: Task, day: string) => {
    const cur = new Set(days.get(t.id))
    const on = !cur.has(day)
    if (on) cur.add(day)
    else cur.delete(day)
    setDays(new Map(days).set(t.id, cur))
    const { error } = on
      ? await db().from('task_days').insert({ task_id: t.id, player_id: me, day })
      : await db().from('task_days').delete().eq('task_id', t.id).eq('player_id', me).eq('day', day)
    if (error) {
      setMsg('שגיאה: ' + error.message)
      return reload()
    }
    const reached = cur.size >= (t.target_count ?? 1)
    if (reached !== !!completions.get(t.id)?.done) await toggleDone(t.id, reached)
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

  // Per-question SET: save the answer, then open just this question's solution (locks that answer).
  const revealQuestion = async (q: Question) => {
    if (!confirm('לראות את הפתרון של השאלה?\nאחרי זה לא תוכל לשנות את התשובה.')) return
    window.clearTimeout(autoTimer.current) // persist() below saves it; a late autosave would hit the lock
    setAutoState('')
    setBusy(true)
    setMsg(null)
    try {
      await persist()
      check(await db().rpc('reveal_question_solution', { p_question: q.id }))
      await reload()
    } catch (e) {
      setMsg('שגיאה: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Self-grade (after the SET's solutions were opened). Saved immediately through a server function.
  const selfGrade = async (q: Question, g: Grade) => {
    Snd[g]()
    const { error } = await db().rpc('set_self_grade', { p_question: q.id, p_grade: g })
    if (error) return setMsg('שגיאה: ' + error.message)
    setAnswers((prev) => {
      const cur = prev.get(q.id) ?? {
        id: '',
        question_id: q.id,
        player_id: me,
        answer: '',
        grade: null,
        grade_comment: '',
        graded_at: null,
        self_grade: null,
        solution_viewed_at: null,
      }
      return new Map(prev).set(q.id, { ...cur, self_grade: g })
    })
  }

  if (!hw) return <p>{msg ?? 'טוען…'}</p>

  const setIds = new Set(tasks.filter(isScored).map((t) => t.id))
  const hwScore = scoreOf(
    questions.filter((q) => setIds.has(q.task_id)).map((q) => q.id),
    (qid) => answers.get(qid),
  )

  return (
    <section>
      <p>
        <Link to="/hw">→ כל השיעורים</Link>
      </p>
      <h2>{hw.title}</h2>
      <p className="muted">
        {statusOf(submission)}
        {hw.due_date && ` · להגשה עד ${fmtDate(hw.due_date)}`}{' '}
        {!submission?.submitted_at && <ReminderButton id={hw.id} title={hw.title} due={hw.due_date} />}
      </p>
      {hwScore.graded > 0 && (
        <div className="card hw-score">
          <Stars score={hwScore} label="ציון השיעור" big celebrate silent />
        </div>
      )}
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
        const setScore = scoreOf(
          qs.map((q) => q.id),
          (qid) => answers.get(qid),
        )
        // Per-question SET: show questions up to the first one not yet rated; the next appears after rating.
        const perQuestion = t.kind === 'question_set' && t.reveal_per_question && withSolutions.has(t.id) && !isLocked
        return (
          <div key={t.id} className={isOpen ? 'card section-acc open' : 'card section-acc'}>
            <button type="button" className="acc-head" aria-expanded={isOpen} onClick={() => toggleOpen(t.id)}>
              <span className={done ? 'acc-check on' : 'acc-check'}>{done ? '✓' : ''}</span>
              <span className="acc-title">
                <strong>{t.title}</strong>
                <span className="muted small">
                  {isScored(t)
                    ? `${answered}/${qs.length} שאלות נענו`
                    : t.target_count
                      ? `צ׳אלנג׳ יומי · ${days.get(t.id)?.size ?? 0}/${t.target_count} ימים`
                      : 'מטלה'}
                  {done ? ' · בוצע' : ''}
                  {isLocked ? ' · פתרונות' : ''}
                </span>
                {isScored(t) && (isLocked || setScore.graded > 0) && <Stars score={setScore} celebrate />}
              </span>
              <span className="acc-chev" aria-hidden>
                ›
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
                {t.kind === 'bidding' && (
                  <BiddingTrainer task={t} questions={qs} answers={answers} solutions={solutions} me={me} onAnswered={reload} />
                )}
                {t.kind === 'question_set' &&
                  qs.map((q, i) => {
                    const a = answers.get(q.id)
                    const solution = solutions.get(q.id)
                    const seen = qLocked(q)
                    return (
                      <div key={q.id} className="question">
                        <h4>שאלה {i + 1}</h4>
                        {q.image_paths.map((p) => (
                          <img key={p} src={imageUrl(p)} alt="" />
                        ))}
                        {q.prompt && <p className="pre">{q.prompt}</p>}
                        {q.board && (
                          <PlayerBoard
                            q={q}
                            solution={solution}
                            onFixed={(b) => setQuestions((qs) => qs.map((x) => (x.id === q.id ? { ...x, board: b } : x)))}
                            heading={`${hw.title} · ${t.title} · שאלה ${i + 1}`}
                            onAnswer={
                              a?.grade || seen
                                ? undefined
                                : (text) => typeAnswer(q.id, withPlayText(drafts.get(q.id) ?? '', text))
                            }
                          />
                        )}
                        <textarea
                          rows={3}
                          placeholder="התשובה שלך…"
                          value={drafts.get(q.id) ?? ''}
                          disabled={!!a?.grade || seen}
                          onChange={(e) => typeAnswer(q.id, e.target.value)}
                        />
                        {a?.grade && (
                          <div className={`grade ${a.grade}`}>
                            <strong>{gradeLabel[a.grade]}</strong>
                            {a.grade_comment && <p className="pre">{a.grade_comment}</p>}
                          </div>
                        )}
                        {perQuestion && !seen && !a?.grade && (
                          <div className="reveal-box">
                            {/* All questions are open; a solution only for a question that was answered. */}
                            <button
                              className="gold"
                              disabled={busy || !(drafts.get(q.id) ?? '').trim()}
                              onClick={() => revealQuestion(q)}
                            >
                              הצג פתרון
                            </button>
                            {!(drafts.get(q.id) ?? '').trim() && (
                              <span className="muted small"> כתבו תשובה כדי לראות את הפתרון</span>
                            )}
                          </div>
                        )}
                        {solution && (
                          <details className="solution-box" open={seen}>
                            <summary>פתרון</summary>
                            <SolutionView s={solution} />
                          </details>
                        )}
                        {perQuestion && seen && !solution && <p className="muted small">אין פתרון כתוב לשאלה הזו</p>}
                        {seen && !a?.grade && (
                          <div className="self-grade">
                            {a?.self_grade ? (
                              // Final once given: only the coach/admin can change the rating (by grading).
                              <span className="small">
                                הדירוג שלי: <strong>{gradeLabel[a.self_grade]}</strong>
                              </span>
                            ) : (
                              <>
                                <span className="muted small">איך הלך לך? (אי אפשר לשנות אחרי הבחירה)</span>
                                {(Object.keys(gradeLabel) as Grade[]).map((g) => (
                                  <button
                                    key={g}
                                    type="button"
                                    className={`grade-btn ${g}`}
                                    onClick={() => selfGrade(q, g)}
                                  >
                                    {gradeLabel[g]}
                                  </button>
                                ))}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                {t.target_count && win && (
                  <DayStrip
                    start={win.start}
                    end={win.end}
                    marked={days.get(t.id) ?? new Set()}
                    target={t.target_count}
                    onToggle={(d) => toggleDay(t, d)}
                  />
                )}
                {t.kind !== 'bidding' && (
                  <DoneBox
                    auto={!!t.target_count}
                    c={completions.get(t.id)}
                    locked={isLocked}
                    onToggle={(done) => toggleDone(t.id, done)}
                    onNote={(note) => setCompletion(t.id, { note })}
                  />
                )}
                {t.kind === 'question_set' && withSolutions.has(t.id) && !isLocked && !t.reveal_per_question && (
                  <div className="reveal-box">
                    {done ? (
                      <button className="gold" disabled={busy} onClick={() => revealSolutions(t)}>
                        הצג פתרונות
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
        {msg ? (
          <span>{msg}</span>
        ) : (
          autoState && (
            <span className="muted small">
              {autoState === 'saving' ? 'שומר…' : autoState === 'saved' ? 'נשמר אוטומטית ✓' : 'לא נשמר – בדוק חיבור'}
            </span>
          )
        )}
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
  auto,
  c,
  locked,
  onToggle,
  onNote,
}: {
  /** Done is set by the daily challenge count, so no checkbox. */
  auto?: boolean
  c: Completion | undefined
  locked: boolean
  onToggle: (done: boolean) => void
  onNote: (note: string) => void
}) {
  return (
    <div className={c?.done ? 'done-box on' : 'done-box'}>
      {!auto && (
        <label className="inline">
          <input
            type="checkbox"
            checked={c?.done ?? false}
            disabled={locked}
            onChange={(e) => onToggle(e.target.checked)}
          />
          ביצעתי את הסעיף
        </label>
      )}
      {!auto && c?.done && c.done_at && <span className="muted small">סומן {fmtDateTime(c.done_at)}</span>}
      <input
        placeholder="הערה (אופציונלי)"
        value={c?.note ?? ''}
        disabled={locked}
        onChange={(e) => onNote(e.target.value)}
      />
    </div>
  )
}
