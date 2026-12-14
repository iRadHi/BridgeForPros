import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  BUCKET,
  check,
  db,
  deleteHomework,
  imageUrl,
  loadHomework,
  loadOpenBoardFixes,
  type BoardFix,
  loadSolutions,
  type Homework,
  type Question,
  type Solution,
  type Task,
} from '../lib/api'
import type { Board } from '../lib/board'
import { maskPlayed } from '../lib/play'
import { extractQuestions } from '../lib/docx'
import type { Profile } from '../lib/supabase'
import SectionEditor, { type NewImage } from '../components/SectionEditor'

async function uploadImage(hwId: string, data: Blob, name: string, mime: string) {
  const path = `${hwId}/${crypto.randomUUID()}-${name.replace(/[^\w.-]/g, '_')}`
  check(await db().storage.from(BUCKET).upload(path, data, { contentType: mime }))
  return path
}

export default function HomeworkEditor() {
  const { id } = useParams()
  const { profile } = useAuth()
  const navigate = useNavigate()

  const [hw, setHw] = useState<Partial<Homework>>({ title: '', instructions: '', due_date: null, published: false })
  const [players, setPlayers] = useState<Profile[]>([])
  const [coaches, setCoaches] = useState<Profile[]>([])
  const isAdmin = profile!.role === 'admin'
  const [assigned, setAssigned] = useState<Set<string>>(new Set())
  const [tasks, setTasks] = useState<Task[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [solutions, setSolutions] = useState<Map<string, Solution>>(new Map())
  const [fixes, setFixes] = useState<BoardFix[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [wasPublished, setWasPublished] = useState(false)
  const [pushNote, setPushNote] = useState<string | null>(null)

  const reload = async () => {
    if (!id) return
    const data = await loadHomework(id)
    setHw(data.hw)
    setWasPublished(data.hw.published)
    setTasks(data.tasks)
    setQuestions(data.questions)
    setSolutions(await loadSolutions(data.questions.map((q) => q.id)))
    setFixes(await loadOpenBoardFixes(data.questions.map((q) => q.id)))
    const hp = check(await db().from('homework_players').select('player_id').eq('homework_id', id)) as {
      player_id: string
    }[]
    setAssigned(new Set(hp.map((r) => r.player_id)))
  }

  useEffect(() => {
    db()
      .from('profiles')
      .select('*')
      .eq('role', 'player')
      .order('full_name')
      .then(({ data }) => {
        const list = (data ?? []) as Profile[]
        setPlayers(list)
        // New homework: all of the coach's players are assigned by default.
        if (!id) setAssigned(new Set(list.map((p) => p.id)))
      })
    if (isAdmin)
      db()
        .from('profiles')
        .select('*')
        .eq('role', 'coach')
        .order('full_name')
        .then(({ data }) => setCoaches((data ?? []) as Profile[]))
    reload().catch((e) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  // ---------- homework details ----------
  const ownerId = hw.coach_id ?? profile!.id
  // Admin filing under a coach: only that coach's players. Otherwise everyone this user can see (RLS).
  const playersOf = (coachId: string) =>
    isAdmin && coachId !== profile!.id ? players.filter((p) => p.coach_id === coachId) : players
  const shownPlayers = playersOf(ownerId)

  const saveDetails = () =>
    run('שומר…', async () => {
      const fields = {
        title: hw.title,
        instructions: hw.instructions,
        due_date: hw.due_date || null,
        published: hw.published,
        // Admin may file the homework under a coach; a coach always owns their own.
        ...(isAdmin ? { coach_id: ownerId } : {}),
      }
      let hwId = id
      if (!hwId) {
        const row = check(
          await db()
            .from('homeworks')
            .insert({ coach_id: profile!.id, ...fields })
            .select('id')
            .single(),
        ) as { id: string }
        hwId = row.id
      } else {
        check(await db().from('homeworks').update(fields).eq('id', hwId))
      }
      check(await db().from('homework_players').delete().eq('homework_id', hwId))
      const toAssign = shownPlayers.filter((p) => assigned.has(p.id))
      if (toAssign.length) {
        check(
          await db()
            .from('homework_players')
            .insert(toAssign.map((p) => ({ homework_id: hwId, player_id: p.id }))),
        )
      }
      // Just published: notify the assigned players (once per homework; a failure doesn't undo the save).
      if (hw.published && !wasPublished) {
        const { data, error } = await db().functions.invoke('send-push', { body: { homework_id: hwId } })
        setPushNote(
          error
            ? 'השיעור פורסם, אבל שליחת ההתראות נכשלה'
            : data?.already
              ? null
              : `נשלחה התראה ל-${data?.sent ?? 0} מכשירים`,
        )
      }
      setWasPublished(!!hw.published)
      if (!id) navigate(`/hw/${hwId}/edit`, { replace: true })
    })

  const removeHomework = () => {
    if (!confirm('למחוק את שיעור הבית כולו, כולל התשובות של השחקנים?')) return
    run('מוחק…', async () => {
      await deleteHomework(id!)
      navigate('/hw')
    })
  }

  // ---------- sections ----------
  const addSection = (kind: Task['kind']) =>
    run('מוסיף סעיף…', async () => {
      const sets = tasks.filter((t) => t.kind === 'question_set').length
      const title = kind === 'question_set' ? `SET ${sets + 1}` : 'מטלה'
      check(await db().from('tasks').insert({ homework_id: id, kind, title, position: tasks.length }))
      await reload()
    })

  const saveTask = (t: Task, patch: Partial<Pick<Task, 'title' | 'instructions' | 'url' | 'reveal_per_question' | 'target_count'>>) =>
    run('שומר…', async () => {
      check(await db().from('tasks').update(patch).eq('id', t.id))
      await reload()
    })

  const deleteTask = (t: Task) => {
    if (!confirm(`למחוק את הסעיף "${t.title}" וכל השאלות בו?`)) return
    run('מוחק…', async () => {
      const qs = questions.filter((q) => q.task_id === t.id)
      const paths = [...qs.flatMap((q) => q.image_paths), ...qs.flatMap((q) => solutions.get(q.id)?.image_paths ?? [])]
      check(await db().from('tasks').delete().eq('id', t.id))
      if (paths.length) await db().storage.from(BUCKET).remove(paths)
      await reload()
    })
  }

  // ---------- questions ----------
  /** Each image becomes a new question at the end of the set. */
  const addImages = (t: Task, images: NewImage[]) =>
    run(`מעלה ${images.length} תמונות…`, async () => {
      const start = questions.filter((q) => q.task_id === t.id).length
      const rows = []
      for (const [i, img] of images.entries()) {
        const path = await uploadImage(id!, img.data, img.name, img.mime)
        rows.push({ task_id: t.id, position: start + i, image_paths: [path] })
      }
      check(await db().from('questions').insert(rows))
      await reload()
    })

  /** An answers file is recognised by its name (e.g. "set1 answers.docx", "set1 תשובות.docx"). */
  const isAnswersFile = (f: File) => /answer|solution|תשוב|פתרו/i.test(f.name)

  /**
   * Import Word files into a set: a questions file, an answers file, or both at once.
   * Both at once: questions are added in file order and each gets the solution at the same place
   * in the answers file. If the two files have a different number of items, ask first.
   */
  const importWord = (t: Task, files: File[]) => {
    const answers = files.filter(isAnswersFile)
    const qFiles = files.filter((f) => !isAnswersFile(f))
    if (files.length > 2 || answers.length > 1 || qFiles.length > 1) {
      alert('אפשר לייבא קובץ שאלות אחד וקובץ תשובות אחד. בשם קובץ התשובות צריכה להופיע המילה answers או תשובות.')
      return
    }
    if (!qFiles.length) return importSolutions(t, answers[0])
    return run('מייבא מ-Word ומעלה תמונות…', async () => {
      const extracted = await extractQuestions(await qFiles[0].arrayBuffer())
      const sols = answers.length ? await extractQuestions(await answers[0].arrayBuffer()) : null
      if (
        sols &&
        sols.length !== extracted.length &&
        !confirm(
          `שימו לב: בקובץ השאלות יש ${extracted.length} שאלות, אבל בקובץ התשובות יש ${sols.length} פתרונות.\n` +
            'ייתכן שהפתרונות לא יתאימו לשאלות. הפתרונות משויכים לפי הסדר בקובץ.\n\nלהמשיך בכל זאת?',
        )
      )
        return
      const start = questions.filter((q) => q.task_id === t.id).length
      const rows = []
      for (const [i, q] of extracted.entries()) {
        const paths = []
        for (const img of q.images) paths.push(await uploadImage(id!, new Blob([img.data.slice()]), img.name, img.mime))
        rows.push({ task_id: t.id, position: start + i, image_paths: paths })
      }
      const created = rows.length
        ? (check(await db().from('questions').insert(rows).select('id, position')) as {
            id: string
            position: number
          }[])
        : []
      created.sort((a, b) => a.position - b.position)
      if (sols) {
        const count = Math.min(sols.length, created.length)
        for (let i = 0; i < count; i++) {
          const paths = []
          for (const img of sols[i].images)
            paths.push(await uploadImage(id!, new Blob([img.data.slice()]), img.name, img.mime))
          check(await db().from('question_solutions').upsert({ question_id: created[i].id, image_paths: paths }))
        }
        alert(`יובאו ${created.length} שאלות ו-${count} פתרונות.`)
      }
      await reload()
    })
  }

  const reorder = (t: Task, ordered: Question[]) => {
    // Show the new order immediately, then persist positions.
    const positioned = ordered.map((q, i) => ({ ...q, position: i }))
    setQuestions([...questions.filter((q) => q.task_id !== t.id), ...positioned])
    run('שומר סדר…', async () => {
      const changed = positioned.filter((q) => ordered.find((o) => o.id === q.id)!.position !== q.position)
      for (const r of await Promise.all(
        changed.map((q) => db().from('questions').update({ position: q.position }).eq('id', q.id)),
      ))
        check(r)
    })
  }

  const saveQuestion = (q: Question, solution: string) =>
    run('שומר…', async () => {
      check(await db().from('questions').update({ prompt: q.prompt }).eq('id', q.id))
      check(await db().from('question_solutions').upsert({ question_id: q.id, solution }))
      await reload()
    })

  // ---------- questions as text ----------
  /** Read the questions' images into text (OCR in the browser). Each is saved as a draft for the coach to check. */
  const convertQuestions = (t: Task, qs: Question[]) =>
    ocrEach(t, qs, 'שאלה', (q) => q.image_paths, async (q, board) => {
      check(await db().from('questions').update({ board }).eq('id', q.id))
    })

  /** Read the solutions' images: their diagram (usually the full deal) fills the hands the question hides. */
  const convertSolutions = (t: Task, qs: Question[]) =>
    ocrEach(t, qs, 'פתרון', (q) => solutions.get(q.id)?.image_paths ?? [], async (q, board) => {
      check(await db().from('question_solutions').update({ board }).eq('question_id', q.id))
    })

  const ocrEach = (
    t: Task,
    qs: Question[],
    what: string,
    pathsOf: (q: Question) => string[],
    save: (q: Question, board: Board) => Promise<void>,
  ) =>
    run('טוען זיהוי טקסט…', async () => {
      const { createOcr } = await import('../lib/ocr')
      const ocr = await createOcr()
      const failed: number[] = []
      try {
        const all = questions.filter((q) => q.task_id === t.id).sort((a, b) => a.position - b.position)
        for (const [i, q] of qs.entries()) {
          setBusy(qs.length > 1 ? `ממיר ${what} ${i + 1} מתוך ${qs.length}…` : `ממיר את ה${what} לטקסט…`)
          try {
            const images = await Promise.all(
              pathsOf(q).map(async (path) => {
                const r = await fetch(imageUrl(path))
                if (!r.ok) throw new Error(`image ${r.status}`)
                return r.blob()
              }),
            )
            await save(q, await ocr.read(images))
          } catch {
            failed.push(all.indexOf(q) + 1)
          }
        }
      } finally {
        await ocr.terminate()
      }
      await reload()
      if (failed.length) alert(`לא הצלחתי להמיר (${what}) בשאלות ${failed.join(', ')}. אפשר לנסות שוב או להזין ידנית.`)
    })

  const saveSolutionBoard = (q: Question, board: Board | null) =>
    run('שומר…', async () => {
      check(await db().from('question_solutions').update({ board }).eq('question_id', q.id))
      await reload()
    })

  /** The question's position (cards already played), recorded by the coach on the play table. */
  /**
   * The question's position (cards already played), recorded by the coach on the play table.
   * Players see it before the solution, so cards of hidden hands are masked there (maskPlayed);
   * the real cards are kept with the solution's diagram, which they see only with the solution.
   */
  const savePosition = (q: Question, played: string[] | undefined) =>
    run('שומר…', async () => {
      const masked = played && maskPlayed(q.board!, played)
      check(await db().from('questions').update({ board: { ...q.board!, played: masked } }).eq('id', q.id))
      const sol = solutions.get(q.id)?.board
      if (sol)
        check(
          await db()
            .from('question_solutions')
            .update({ board: { ...sol, played } })
            .eq('question_id', q.id),
        )
      await reload()
    })

  const saveBoard = (q: Question, board: Board | null) =>
    run('שומר…', async () => {
      check(await db().from('questions').update({ board }).eq('id', q.id))
      // The coach checked the board: players' reports on it are handled.
      if (fixes.some((f) => f.question_id === q.id))
        check(
          await db()
            .from('board_fixes')
            .update({ reviewed_at: new Date().toISOString() })
            .eq('question_id', q.id)
            .is('reviewed_at', null),
        )
      await reload()
    })

  // ---------- solutions ----------
  /**
   * Word file of solutions laid out like the questions file: a number, then the solution image(s).
   * Solutions go by their order in the file: the 1st solution to the 1st question of the set, and so on.
   * If the file has a different number of solutions than the set has questions, ask before importing.
   */
  const importSolutions = (t: Task, file: File) =>
    run('מייבא פתרונות מ-Word…', async () => {
      const extracted = await extractQuestions(await file.arrayBuffer())
      const qs = questions.filter((q) => q.task_id === t.id).sort((a, b) => a.position - b.position)
      if (
        extracted.length !== qs.length &&
        !confirm(
          `שימו לב: בקובץ הפתרונות יש ${extracted.length} פתרונות, אבל ב-"${t.title}" יש ${qs.length} שאלות.\n` +
            'ייתכן שהפתרונות לא יתאימו לשאלות. הפתרונות משויכים לפי הסדר בקובץ.\n\nלהמשיך בכל זאת?',
        )
      )
        return
      const count = Math.min(extracted.length, qs.length)
      for (let i = 0; i < count; i++) {
        const paths = []
        for (const img of extracted[i].images)
          paths.push(await uploadImage(id!, new Blob([img.data.slice()]), img.name, img.mime))
        const old = solutions.get(qs[i].id)?.image_paths ?? []
        check(await db().from('question_solutions').upsert({ question_id: qs[i].id, image_paths: paths }))
        if (old.length) await db().storage.from(BUCKET).remove(old)
      }
      await reload()
      alert(
        `יובאו פתרונות ל-${count} מתוך ${qs.length} שאלות.` +
          (extracted.length > qs.length ? `\n${extracted.length - qs.length} פתרונות אחרונים בקובץ לא יובאו.` : '') +
          (qs.length > extracted.length ? `\nל-${qs.length - extracted.length} שאלות אחרונות אין פתרון.` : ''),
      )
    })

  const addSolutionImage = (q: Question, file: File) =>
    run('מעלה תמונת פתרון…', async () => {
      const path = await uploadImage(id!, file, file.name, file.type)
      const cur = solutions.get(q.id)?.image_paths ?? []
      check(
        await db()
          .from('question_solutions')
          .upsert({ question_id: q.id, image_paths: [...cur, path] }),
      )
      await reload()
    })

  const removeSolutionImage = (q: Question, path: string) => {
    if (!confirm('להסיר את תמונת הפתרון?')) return
    run('מסיר…', async () => {
      const cur = solutions.get(q.id)?.image_paths ?? []
      check(
        await db()
          .from('question_solutions')
          .update({ image_paths: cur.filter((p) => p !== path) })
          .eq('question_id', q.id),
      )
      await db().storage.from(BUCKET).remove([path])
      await reload()
    })
  }

  const deleteQuestion = (q: Question) => {
    if (!confirm('למחוק את השאלה?')) return
    run('מוחק…', async () => {
      check(await db().from('questions').delete().eq('id', q.id))
      const paths = [...q.image_paths, ...(solutions.get(q.id)?.image_paths ?? [])]
      if (paths.length) await db().storage.from(BUCKET).remove(paths)
      await reload()
    })
  }

  const addImageToQuestion = (q: Question, file: File) =>
    run('מעלה תמונה…', async () => {
      const path = await uploadImage(id!, file, file.name, file.type)
      check(
        await db()
          .from('questions')
          .update({ image_paths: [...q.image_paths, path] })
          .eq('id', q.id),
      )
      await reload()
    })

  const removeImage = (q: Question, path: string) => {
    if (!confirm('להסיר את התמונה?')) return
    run('מסיר…', async () => {
      check(
        await db()
          .from('questions')
          .update({ image_paths: q.image_paths.filter((p) => p !== path) })
          .eq('id', q.id),
      )
      await db().storage.from(BUCKET).remove([path])
      await reload()
    })
  }

  const changeOwner = (coachId: string) => {
    setHw({ ...hw, coach_id: coachId })
    const list = playersOf(coachId)
    // New homework: assign all of that coach's players; existing: keep only those that still fit.
    setAssigned(new Set(list.filter((p) => !id || assigned.has(p.id)).map((p) => p.id)))
  }

  const togglePlayer = (pid: string) => {
    const next = new Set(assigned)
    if (next.has(pid)) next.delete(pid)
    else next.add(pid)
    setAssigned(next)
  }

  return (
    <section className="editor">
      <p>
        <Link to="/hw">→ חזרה</Link>
      </p>
      <h2>{id ? 'עריכת שיעור בית' : 'שיעור בית חדש'}</h2>

      <div className="card">
        <label>
          כותרת
          <input
            value={hw.title ?? ''}
            placeholder="למשל: שיעורי בית 21/11"
            onChange={(e) => setHw({ ...hw, title: e.target.value })}
          />
        </label>
        <label>
          להגשה עד
          <input
            type="date"
            value={hw.due_date ?? ''}
            onChange={(e) => setHw({ ...hw, due_date: e.target.value || null })}
          />
        </label>
        <label>
          הנחיות כלליות
          <textarea
            rows={4}
            value={hw.instructions ?? ''}
            onChange={(e) => setHw({ ...hw, instructions: e.target.value })}
          />
        </label>
        {isAdmin && (
          <label>
            מאמן
            <select value={ownerId} onChange={(e) => changeOwner(e.target.value)}>
              <option value={profile!.id}>אני (אדמין)</option>
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name || c.username}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset>
          <legend>שחקנים</legend>
          {shownPlayers.length === 0 && <span className="muted">אין שחקנים משויכים</span>}
          <div className="chips">
            {shownPlayers.map((p) => (
              <label key={p.id} className={assigned.has(p.id) ? 'chip on' : 'chip'}>
                <input type="checkbox" checked={assigned.has(p.id)} onChange={() => togglePlayer(p.id)} />
                {p.full_name || p.username}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="inline">
          <input
            type="checkbox"
            checked={!!hw.published}
            onChange={(e) => setHw({ ...hw, published: e.target.checked })}
          />
          פורסם (השחקנים רואים אותו)
        </label>
        <div className="row spread">
          <button onClick={saveDetails} disabled={!!busy || !hw.title}>
            {id ? 'שמור פרטים' : 'צור והמשך לסעיפים'}
          </button>
          {id && (
            <button className="danger" onClick={removeHomework} disabled={!!busy}>
              מחק שיעור
            </button>
          )}
        </div>
        {pushNote && <p className="muted small">🔔 {pushNote}</p>}
      </div>

      {id && (
        <>
          <h3>סעיפים</h3>
          {tasks.length === 0 && <p className="empty">♣ הוסף סעיף ראשון – סט שאלות או מטלה ♣</p>}
          {tasks.map((t) => (
            <SectionEditor
              key={t.id}
              homeworkTitle={hw.title ?? ''}
              task={t}
              questions={questions.filter((q) => q.task_id === t.id).sort((a, b) => a.position - b.position)}
              solutions={solutions}
              fixes={fixes}
              disabled={!!busy}
              onSaveTask={saveTask}
              onDeleteTask={deleteTask}
              onAddImages={addImages}
              onImportWord={importWord}
              onImportSolutions={importSolutions}
              onAddSolutionImage={addSolutionImage}
              onRemoveSolutionImage={removeSolutionImage}
              onReorder={reorder}
              onSaveQuestion={saveQuestion}
              onDeleteQuestion={deleteQuestion}
              onAddImageToQuestion={addImageToQuestion}
              onRemoveImage={removeImage}
              onConvert={convertQuestions}
              onSaveBoard={saveBoard}
              onConvertSolutions={convertSolutions}
              onSaveSolutionBoard={saveSolutionBoard}
              onSavePosition={savePosition}
            />
          ))}
          <div className="add-section">
            <button className="gold" onClick={() => addSection('question_set')} disabled={!!busy}>
              + סט שאלות
            </button>
            <button className="gold" onClick={() => addSection('external')} disabled={!!busy}>
              + מטלה (אתר / קריאה)
            </button>
          </div>
        </>
      )}

      {(busy || error) && (
        <div className={error ? 'toast error' : 'toast'} onClick={() => setError(null)}>
          {error ?? busy}
        </div>
      )}
    </section>
  )
}
