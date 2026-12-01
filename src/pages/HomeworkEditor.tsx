import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import {
  BUCKET,
  check,
  db,
  deleteHomework,
  loadHomework,
  loadSolutions,
  type Homework,
  type Question,
  type Solution,
  type Task,
} from '../lib/api'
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
  const [assigned, setAssigned] = useState<Set<string>>(new Set())
  const [tasks, setTasks] = useState<Task[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [solutions, setSolutions] = useState<Map<string, Solution>>(new Map())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = async () => {
    if (!id) return
    const data = await loadHomework(id)
    setHw(data.hw)
    setTasks(data.tasks)
    setQuestions(data.questions)
    setSolutions(await loadSolutions(data.questions.map((q) => q.id)))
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
  const saveDetails = () =>
    run('שומר…', async () => {
      const fields = {
        title: hw.title,
        instructions: hw.instructions,
        due_date: hw.due_date || null,
        published: hw.published,
      }
      let hwId = id
      if (!hwId) {
        const row = check(
          await db()
            .from('homeworks')
            .insert({ ...fields, coach_id: profile!.id })
            .select('id')
            .single(),
        ) as { id: string }
        hwId = row.id
      } else {
        check(await db().from('homeworks').update(fields).eq('id', hwId))
      }
      check(await db().from('homework_players').delete().eq('homework_id', hwId))
      if (assigned.size) {
        check(
          await db()
            .from('homework_players')
            .insert([...assigned].map((player_id) => ({ homework_id: hwId, player_id }))),
        )
      }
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

  const saveTask = (t: Task, patch: Pick<Task, 'title' | 'instructions' | 'url'>) =>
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

  const importWord = (t: Task, file: File) =>
    run('מייבא מ-Word ומעלה תמונות…', async () => {
      const extracted = await extractQuestions(await file.arrayBuffer())
      const start = questions.filter((q) => q.task_id === t.id).length
      const rows = []
      for (const [i, q] of extracted.entries()) {
        const paths = []
        for (const img of q.images) paths.push(await uploadImage(id!, new Blob([img.data.slice()]), img.name, img.mime))
        rows.push({ task_id: t.id, position: start + i, image_paths: paths })
      }
      if (rows.length) check(await db().from('questions').insert(rows))
      await reload()
    })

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

  // ---------- solutions ----------
  /**
   * Word file of solutions laid out like the questions file: a number, then the solution image(s).
   * Number n goes to question n of the set (by current order); unnumbered blocks go by order.
   */
  const importSolutions = (t: Task, file: File) =>
    run('מייבא פתרונות מ-Word…', async () => {
      const extracted = await extractQuestions(await file.arrayBuffer())
      const qs = questions.filter((q) => q.task_id === t.id).sort((a, b) => a.position - b.position)
      let done = 0
      const skipped: string[] = []
      for (const [i, ex] of extracted.entries()) {
        const n = /^\d+$/.test(ex.label) ? Number(ex.label) : i + 1
        const q = qs[n - 1]
        if (!q) {
          skipped.push(ex.label || String(i + 1))
          continue
        }
        const paths = []
        for (const img of ex.images)
          paths.push(await uploadImage(id!, new Blob([img.data.slice()]), img.name, img.mime))
        const old = solutions.get(q.id)?.image_paths ?? []
        check(await db().from('question_solutions').upsert({ question_id: q.id, image_paths: paths }))
        if (old.length) await db().storage.from(BUCKET).remove(old)
        done++
      }
      await reload()
      const missing = qs.length - done
      alert(
        `יובאו פתרונות ל-${done} מתוך ${qs.length} שאלות.` +
          (skipped.length ? `\nאין שאלה מתאימה לפתרונות: ${skipped.join(', ')}` : '') +
          (missing > 0 ? `\nל-${missing} שאלות אין פתרון בקובץ.` : ''),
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
        <fieldset>
          <legend>שחקנים</legend>
          {players.length === 0 && <span className="muted">אין שחקנים משויכים</span>}
          <div className="chips">
            {players.map((p) => (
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
      </div>

      {id && (
        <>
          <h3>סעיפים</h3>
          {tasks.length === 0 && <p className="empty">♣ הוסף סעיף ראשון – סט שאלות או מטלה ♣</p>}
          {tasks.map((t) => (
            <SectionEditor
              key={t.id}
              task={t}
              questions={questions.filter((q) => q.task_id === t.id).sort((a, b) => a.position - b.position)}
              solutions={solutions}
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
