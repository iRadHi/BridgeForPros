import { useState, type ClipboardEvent, type DragEvent } from 'react'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { fmtDateTime, hasSolution, imageUrl, playerName, type BoardFix, type Question, type Solution, type Task } from '../lib/api'
import { SEATS, SUITS, emptyBoard, seatName, type Board } from '../lib/board'
import { completeDeal } from '../lib/play'
import BoardEditor from './BoardEditor'
import PlayTable from './PlayTable'
import Modal from './Modal'

export interface NewImage {
  data: Blob
  name: string
  mime: string
}

interface Props {
  /** The homework's title – shown on the play table. */
  homeworkTitle: string
  task: Task
  questions: Question[]
  solutions: Map<string, Solution>
  disabled: boolean
  onSaveTask: (t: Task, patch: Partial<Pick<Task, 'title' | 'instructions' | 'url' | 'reveal_per_question' | 'target_count'>>) => void
  onDeleteTask: (t: Task) => void
  /** Move the section one place up (-1) or down (+1). */
  onMoveTask: (t: Task, dir: -1 | 1) => void
  canMoveUp: boolean
  canMoveDown: boolean
  onAddImages: (t: Task, images: NewImage[]) => void
  onImportWord: (t: Task, files: File[]) => void
  onImportSolutions: (t: Task, file: File) => void
  onAddSolutionImage: (q: Question, file: File) => void
  onRemoveSolutionImage: (q: Question, path: string) => void
  onReorder: (t: Task, ordered: Question[]) => void
  onSaveQuestion: (q: Question, solution: string) => void
  onDeleteQuestion: (q: Question) => void
  onAddImageToQuestion: (q: Question, file: File) => void
  onRemoveImage: (q: Question, path: string) => void
  /** Read questions' images into text (hands, auction…). */
  onConvert: (t: Task, qs: Question[]) => void
  onSaveBoard: (q: Question, board: Board | null) => void
  onConvertSolutions: (t: Task, qs: Question[]) => void
  onSaveSolutionBoard: (q: Question, board: Board | null) => void
  onSavePosition: (q: Question, played: string[] | undefined) => void
  onApproveBoard: (q: Question) => void
  /** Players' board reports the coach hasn't checked yet. */
  fixes: BoardFix[]
}

const imagesFrom = (files: FileList | File[]) =>
  [...files]
    .filter((f) => f.type.startsWith('image/'))
    .map((f) => ({ data: f as Blob, name: f.name || 'image.png', mime: f.type }))

/** One section of a homework: a question set or a task (site / reading). */
export default function SectionEditor(p: Props) {
  const [title, setTitle] = useState(p.task.title)
  const [instructions, setInstructions] = useState(p.task.instructions)
  const [url, setUrl] = useState(p.task.url ?? '')
  const [target, setTarget] = useState(p.task.target_count ? String(p.task.target_count) : '')
  const [openId, setOpenId] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const isSet = p.task.kind === 'question_set'
  const dirty =
    title !== p.task.title ||
    instructions !== p.task.instructions ||
    url !== (p.task.url ?? '') ||
    target !== (p.task.target_count ? String(p.task.target_count) : '')

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = p.questions.findIndex((q) => q.id === active.id)
    const to = p.questions.findIndex((q) => q.id === over.id)
    p.onReorder(p.task, arrayMove(p.questions, from, to))
  }

  const add = (images: NewImage[]) => {
    if (images.length) p.onAddImages(p.task, images)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const files = [...e.dataTransfer.files]
    const word = files.filter((f) => f.name.toLowerCase().endsWith('.docx'))
    if (word.length) p.onImportWord(p.task, word)
    else add(imagesFrom(files))
  }

  const onPaste = (e: ClipboardEvent) => {
    const images = imagesFrom(e.clipboardData.files)
    if (images.length) {
      e.preventDefault()
      add(images)
    }
  }

  // Paste button (mainly for phones): read images from the clipboard API.
  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read()
      const images: NewImage[] = []
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'))
        if (type) images.push({ data: await item.getType(type), name: 'pasted.png', mime: type })
      }
      if (images.length) add(images)
      else alert('אין תמונה בלוח ההעתקה')
    } catch {
      alert('לא הצלחתי לקרוא מלוח ההעתקה. נסה Ctrl+V או בחירת קובץ.')
    }
  }

  const open = p.questions.find((q) => q.id === openId)
  const closed = p.questions.filter((q) => q.board?.issues?.length)

  // Convert the questions that have no text yet; if all have, offer to re-read the unchecked ones.
  // Questions the coach already checked are never overwritten.
  const convertSet = () => {
    const missing = p.questions.filter((q) => !q.board && q.image_paths.length)
    if (missing.length) return p.onConvert(p.task, missing)
    const unchecked = p.questions.filter((q) => q.board?.source === 'ocr' && q.image_paths.length)
    if (!unchecked.length) return alert('כל השאלות כבר הומרו ונבדקו.')
    if (confirm(`לזהות מחדש מהתמונה את ${unchecked.length} השאלות שעוד לא נבדקו?`)) p.onConvert(p.task, unchecked)
  }

  // Solutions with images whose diagram wasn't read yet.
  const convertSolutions = () => {
    const withImages = p.questions.filter((q) => p.solutions.get(q.id)?.image_paths.length)
    if (!withImages.length) return alert('אין תמונות פתרון בסט הזה.')
    const missing = withImages.filter((q) => !p.solutions.get(q.id)!.board)
    if (missing.length) return p.onConvertSolutions(p.task, missing)
    if (confirm(`כל הפתרונות כבר הומרו. לזהות מחדש את ${withImages.length} הפתרונות? תיקונים שנעשו יוחלפו.`))
      p.onConvertSolutions(p.task, withImages)
  }

  return (
    <div className="card section">
      <div className="row spread">
        <span className="kind">{isSet ? '♠ סט שאלות' : '♦ מטלה'}</span>
        <span className="row">
          <button
            className="small"
            title="הזז למעלה"
            disabled={p.disabled || !p.canMoveUp}
            onClick={() => p.onMoveTask(p.task, -1)}
          >
            ▲
          </button>
          <button
            className="small"
            title="הזז למטה"
            disabled={p.disabled || !p.canMoveDown}
            onClick={() => p.onMoveTask(p.task, 1)}
          >
            ▼
          </button>
          <button className="danger small" disabled={p.disabled} onClick={() => p.onDeleteTask(p.task)}>
            מחק סעיף
          </button>
        </span>
      </div>
      <label>
        שם הסעיף
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        הנחיות לסעיף
        <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
      </label>
      <label>
        קישור (אופציונלי)
        <input dir="ltr" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      {!isSet && (
        <label>
          צ׳אלנג׳ יומי – כמה ימים לבצע (ריק = מטלה רגילה)
          <input
            type="number"
            inputMode="numeric"
            min={1}
            placeholder="למשל 3"
            value={target}
            onChange={(e) => setTarget(e.target.value.replace(/\D/g, ''))}
          />
        </label>
      )}
      {dirty && (
        <button
          disabled={p.disabled || !title}
          onClick={() =>
            p.onSaveTask(p.task, { title, instructions, url: url || null, target_count: Number(target) || null })
          }
        >
          שמור סעיף
        </button>
      )}

      {isSet && (
        <>
          <label className="inline">
            <input
              type="checkbox"
              checked={p.task.reveal_per_question}
              disabled={p.disabled}
              onChange={(e) => p.onSaveTask(p.task, { reveal_per_question: e.target.checked })}
            />
            פתרון אחרי כל שאלה (אחרת – כל הפתרונות בסיום ה-SET)
          </label>
          <h4 className="sub">
            שאלות ({p.questions.length})
            {p.questions.length > 1 && <span className="muted small"> · גרור כדי לשנות סדר</span>}
          </h4>
          {closed.length > 0 && (
            <div className="board-closed row">
              <strong>🔒 בורדים שממתינים לתיקון (השחקנים לא יכולים לשחק בהם):</strong>
              {closed.map((q) => (
                <button key={q.id} type="button" className="secondary small" onClick={() => setOpenId(q.id)}>
                  שאלה {p.questions.indexOf(q) + 1}
                </button>
              ))}
            </div>
          )}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={p.questions.map((q) => q.id)} strategy={rectSortingStrategy}>
              <div className="q-grid">
                {p.questions.map((q, i) => (
                  <QuestionTile
                    key={q.id}
                    q={q}
                    n={i + 1}
                    solution={p.solutions.get(q.id)}
                    reported={p.fixes.some((f) => f.question_id === q.id)}
                    onOpen={() => setOpenId(q.id)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {p.questions.length > 0 && (
            <div className="row solutions-row">
              <span className="muted small">
                פתרונות: {p.questions.filter((q) => hasSolution(p.solutions.get(q.id))).length}/{p.questions.length}
                {' · '}
                טקסט: {p.questions.filter((q) => q.board).length}/{p.questions.length}
                {p.questions.some((q) => q.board?.source === 'ocr') &&
                  ` (${p.questions.filter((q) => q.board?.source === 'ocr').length} לבדיקה)`}
                {' · '}
                חלוקה מלאה מהפתרון:{' '}
                {p.questions.filter((q) => fullDealOf(q, p.solutions.get(q.id))).length}/{p.questions.length}
              </span>
              <button className="secondary small" disabled={p.disabled} onClick={convertSet}>
                🔎 המר שאלות לטקסט
              </button>
              <button className="secondary small" disabled={p.disabled} onClick={convertSolutions}>
                🔎 המר פתרונות (חלוקה מלאה)
              </button>
              <label className="button secondary small">
                ייבוא פתרונות מ-Word
                <input
                  type="file"
                  accept=".docx"
                  hidden
                  disabled={p.disabled}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) p.onImportSolutions(p.task, f)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          )}

          <div
            className={dragOver ? 'dropzone over' : 'dropzone'}
            tabIndex={0}
            onPaste={onPaste}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <p>
              גרור לכאן תמונות של שאלות, או קובץ Word (אפשר יחד עם קובץ התשובות),
              <br />
              או לחץ כאן והדבק <span dir="ltr">Ctrl+V</span>. כל תמונה = שאלה חדשה.
            </p>
            <div className="row center-row">
              <label className="button">
                📷 בחר תמונות
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  disabled={p.disabled}
                  onChange={(e) => {
                    add(imagesFrom(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
              </label>
              <button className="secondary" disabled={p.disabled} onClick={pasteFromClipboard}>
                📋 הדבק
              </button>
              <label className="button secondary">
                ייבוא מ-Word
                <input
                  type="file"
                  accept=".docx"
                  multiple
                  hidden
                  disabled={p.disabled}
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])]
                    if (files.length) p.onImportWord(p.task, files)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          </div>
        </>
      )}

      {open && (
        <QuestionSheet
          key={open.id + open.image_paths.join()}
          q={open}
          n={p.questions.indexOf(open) + 1}
          heading={`${p.homeworkTitle} · ${p.task.title} · שאלה ${p.questions.indexOf(open) + 1}`}
          solution={p.solutions.get(open.id)}
          fixes={p.fixes.filter((f) => f.question_id === open.id)}
          disabled={p.disabled}
          onClose={() => setOpenId(null)}
          onSave={p.onSaveQuestion}
          onDelete={(q) => {
            setOpenId(null)
            p.onDeleteQuestion(q)
          }}
          onAddImage={p.onAddImageToQuestion}
          onRemoveImage={p.onRemoveImage}
          onAddSolutionImage={p.onAddSolutionImage}
          onRemoveSolutionImage={p.onRemoveSolutionImage}
          onConvert={(q) => p.onConvert(p.task, [q])}
          onSaveBoard={p.onSaveBoard}
          onSaveSolutionBoard={p.onSaveSolutionBoard}
          onConvertSolution={(q) => p.onConvertSolutions(p.task, [q])}
          onSavePosition={p.onSavePosition}
          onApproveBoard={p.onApproveBoard}
        />
      )}
    </div>
  )
}

function QuestionTile({
  q,
  n,
  solution,
  reported,
  onOpen,
}: {
  q: Question
  n: number
  solution?: Solution
  reported: boolean
  onOpen: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: q.id })
  const solved = hasSolution(solution)
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={isDragging ? 'q-tile dragging' : 'q-tile'}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onOpen}
      {...attributes}
      {...listeners}
    >
      <span className="q-num">{n}</span>
      <span className="q-face">
        {q.image_paths[0] ? (
          <img src={imageUrl(q.image_paths[0])} alt="" draggable={false} />
        ) : (
          <span className="q-text">{q.prompt || 'ללא תמונה'}</span>
        )}
        {q.image_paths.length > 1 && <span className="q-more">+{q.image_paths.length - 1}</span>}
        {q.board?.issues?.length ? (
          <span className="q-board closed">🔒 לתיקון</span>
        ) : reported ? (
          <span className="q-board player">{q.board?.source === 'player' ? '🛠 שחקן תיקן' : '⚠ דיווח שחקן'}</span>
        ) : (
          q.board && (
            <span className={q.board.source === 'ocr' ? 'q-board ocr' : 'q-board ok'}>
              {q.board.source === 'ocr' ? '⚠ טקסט' : '✓ טקסט'}
            </span>
          )
        )}
      </span>
      {/* Solution preview */}
      <span className={solved ? 'q-sol' : 'q-sol none'}>
        {solution?.image_paths[0] ? (
          <img src={imageUrl(solution.image_paths[0])} alt="" draggable={false} />
        ) : (
          <span className="q-text">{solved ? solution!.solution : 'אין פתרון'}</span>
        )}
        {solved && <span className="q-sol-tag">פתרון</span>}
      </span>
    </button>
  )
}

function QuestionSheet(p: {
  q: Question
  n: number
  heading: string
  solution: Solution | undefined
  fixes: BoardFix[]
  disabled: boolean
  onClose: () => void
  onSave: (q: Question, solution: string) => void
  onDelete: (q: Question) => void
  onAddImage: (q: Question, file: File) => void
  onRemoveImage: (q: Question, path: string) => void
  onAddSolutionImage: (q: Question, file: File) => void
  onRemoveSolutionImage: (q: Question, path: string) => void
  onConvert: (q: Question) => void
  onSaveBoard: (q: Question, board: Board | null) => void
  onSaveSolutionBoard: (q: Question, board: Board | null) => void
  onConvertSolution: (q: Question) => void
  onSavePosition: (q: Question, played: string[] | undefined) => void
  onApproveBoard: (q: Question) => void
}) {
  const [prompt, setPrompt] = useState(p.q.prompt)
  const [manual, setManual] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [solution, setSolution] = useState(p.solution?.solution ?? '')

  return (
    <Modal title={`שאלה ${p.n}`} onClose={p.onClose}>
      {p.q.image_paths.map((path) => (
        <div key={path} className="img-wrap">
          <img src={imageUrl(path)} alt="" />
          <button className="danger small" disabled={p.disabled} onClick={() => p.onRemoveImage(p.q, path)}>
            הסר תמונה
          </button>
        </div>
      ))}
      <label className="button small secondary">
        + הוסף תמונה לשאלה
        <input
          type="file"
          accept="image/*"
          hidden
          disabled={p.disabled}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) p.onAddImage(p.q, f)
            e.target.value = ''
          }}
        />
      </label>
      <label>
        טקסט לשאלה (אופציונלי)
        <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </label>
      <h4 className="sub">השאלה כטקסט (הכנה למשחק הבורד)</h4>
      {!!p.q.board?.issues?.length && (
        <div className="board-closed">
          <strong>🔒 הבורד סגור למשחק אצל השחקנים</strong>
          <ul>
            {p.q.board.issues.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <p className="small">
            תקנו את הנתונים למטה ושמרו. אם חסרים קלפים שכבר שוחקו: פתחו את הבורד, שחקו אותם לפי השאלה ולחצו „שמור כמצב
            השאלה”. הבורד ייפתח לבד כשיהיה תקין.
          </p>
          <button
            type="button"
            className="secondary small"
            disabled={p.disabled}
            onClick={() => {
              if (confirm('לפתוח את הבורד לשחקנים למרות הבעיות שנמצאו?')) p.onApproveBoard(p.q)
            }}
          >
            הבורד תקין – פתח בכל זאת
          </button>
        </div>
      )}
      {p.q.board && (
        <button type="button" className="gold small play-btn" onClick={() => setPlaying(true)}>
          ▶ שחק את הבורד
        </button>
      )}
      {playing && p.q.board && (
        <PlayTable
          board={p.q.board}
          solution={p.solution?.board}
          solver
          onClose={() => setPlaying(false)}
          onSavePosition={(played) => p.onSavePosition(p.q, played)}
          heading={p.heading}
        />
      )}
      {p.fixes.length > 0 && (
        <ul className="board-fixes">
          {p.fixes.map((f) => (
            <li key={f.id}>
              {f.after ? '🛠' : '⚠'} <strong>{playerName(f)}</strong> {f.after ? 'תיקן/ה את הבורד' : 'דיווח/ה על בעיה בבורד'} ·{' '}
              {fmtDateTime(f.created_at)}
              {f.note && <div className="pre">„{f.note}”</div>}
            </li>
          ))}
          <li className="muted small">בדקו מול התמונה ולחצו שמור – הדיווח יסומן כטופל.</li>
        </ul>
      )}
      {p.q.board || manual ? (
        <BoardEditor
          key={JSON.stringify(p.q.board)}
          board={p.q.board ?? emptyBoard()}
          saved={!!p.q.board}
          disabled={p.disabled}
          solution={p.solution?.board}
          onSave={(b) => p.onSaveBoard(p.q, b)}
          onReconvert={() => {
            if (!p.q.board || confirm('לזהות מחדש מהתמונה? התיקונים שנעשו בשאלה הזאת יוחלפו.')) p.onConvert(p.q)
          }}
          onRemove={() => {
            if (!p.q.board) return setManual(false)
            if (confirm('למחוק את ההמרה לטקסט של השאלה?')) p.onSaveBoard(p.q, null)
          }}
        />
      ) : (
        <div className="row">
          <button type="button" disabled={p.disabled || !p.q.image_paths.length} onClick={() => p.onConvert(p.q)}>
            🔎 המר מהתמונה
          </button>
          <button type="button" className="secondary" disabled={p.disabled} onClick={() => setManual(true)}>
            הזנה ידנית
          </button>
        </div>
      )}
      <h4 className="sub">פתרון רשמי</h4>
      <p className="muted small">השחקן יראה אותו אחרי שסימן את ה-SET כבוצע ובחר לראות פתרונות, או אחרי דירוג.</p>
      {p.solution?.image_paths.map((path) => (
        <div key={path} className="img-wrap">
          <img src={imageUrl(path)} alt="פתרון" />
          <button className="danger small" disabled={p.disabled} onClick={() => p.onRemoveSolutionImage(p.q, path)}>
            הסר תמונת פתרון
          </button>
        </div>
      ))}
      <label className="button small secondary">
        + הוסף תמונת פתרון
        <input
          type="file"
          accept="image/*"
          hidden
          disabled={p.disabled}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) p.onAddSolutionImage(p.q, f)
            e.target.value = ''
          }}
        />
      </label>
      {!!p.solution?.image_paths.length && (
        <SolutionDeal
          q={p.q}
          solution={p.solution}
          disabled={p.disabled}
          onConvert={() => p.onConvertSolution(p.q)}
          onSave={(b) => p.onSaveSolutionBoard(p.q, b)}
        />
      )}
      <label>
        טקסט פתרון (אופציונלי)
        <textarea rows={4} value={solution} onChange={(e) => setSolution(e.target.value)} />
      </label>
      <div className="sheet-actions">
        <button className="danger" disabled={p.disabled} onClick={() => p.onDelete(p.q)}>
          מחק שאלה
        </button>
        <button
          disabled={p.disabled}
          onClick={() => {
            p.onSave({ ...p.q, prompt }, solution)
            p.onClose()
          }}
        >
          שמור
        </button>
      </div>
    </Modal>
  )
}

/** The question's hands with the hidden ones from the solution's diagram, when they agree; else null. */
function fullDealOf(q: Question, s: Solution | undefined) {
  if (!q.board || !s?.board) return null
  const d = completeDeal(q.board, s.board.hands)
  return d && d.random.length === 0 ? d : null
}

/** The solution's diagram as data: what was read, whether it fits the question, and a form to fix it. */
function SolutionDeal(p: {
  q: Question
  solution: Solution
  disabled: boolean
  onConvert: () => void
  onSave: (b: Board) => void
}) {
  const [edit, setEdit] = useState(false)
  const b = p.solution.board
  const seats = b ? SEATS.filter((s) => b.hands[s]) : []
  const full = fullDealOf(p.q, p.solution)
  const missing = p.q.board ? SEATS.filter((s) => !p.q.board!.hands[s]) : []
  return (
    <div className="solution-deal">
      <strong>חלוקה מהפתרון (למשחק הבורד)</strong>
      {!b ? (
        <p className="muted small">הפתרון עוד לא הומר.</p>
      ) : (
        <p className={full ? 'board-status ok' : 'board-status ocr'}>
          {!seats.length
            ? 'לא נמצאה חלוקה בתמונות הפתרון.'
            : `זוהו ${seats.length} ידיים (${seats.map((s) => seatName[s]).join(', ')}). `}
          {full
            ? missing.length
              ? `✓ משלים את הידיים החסרות בשאלה (${missing.map((s) => seatName[s]).join(', ')}).` +
                (full.byPlace ? ' בפתרון אין שושנת רוחות – הידיים שובצו לפי מיקומן בתמונה. בדקו:' : '')
              : '✓ תואם לשאלה.'
            : seats.length
              ? '⚠ לא תואם לידיים שבשאלה או שחסרות ידיים – בדקו ותקנו.'
              : ''}
        </p>
      )}
      {full?.byPlace && (
        <div className="row">
          {missing.map((s) => (
            <span key={s} className="small">
              {seatName[s]}: {full.hands[s].map((h, i) => SUITS[i] + (h ? h.replace('T', '10') : '—')).join(' ')}
            </span>
          ))}
          <button
            type="button"
            className="small"
            disabled={p.disabled}
            onClick={() => p.onSave({ ...b!, hands: Object.fromEntries(missing.map((s) => [s, full.hands[s]])) })}
          >
            ✓ נכון
          </button>
          {missing.length === 2 && (
            <button
              type="button"
              className="secondary small"
              disabled={p.disabled}
              onClick={() =>
                p.onSave({ ...b!, hands: { [missing[0]]: full.hands[missing[1]], [missing[1]]: full.hands[missing[0]] } })
              }
            >
              ⇄ החלף בין {seatName[missing[0]]} ל{seatName[missing[1]]}
            </button>
          )}
        </div>
      )}
      <div className="row">
        <button type="button" className="secondary small" disabled={p.disabled} onClick={p.onConvert}>
          🔎 {b ? 'זהה מחדש' : 'המר'} מתמונות הפתרון
        </button>
        {b && (
          <button type="button" className="secondary small" onClick={() => setEdit(!edit)}>
            {edit ? 'סגור עריכה' : '✏ תקן ידיים'}
          </button>
        )}
      </div>
      {edit && b && (
        <BoardEditor
          key={JSON.stringify(b)}
          board={b}
          saved
          disabled={p.disabled}
          status="ידיים מהפתרון – רק הידיים משמשות למשחק. תקנו מול תמונת הפתרון ושמרו."
          saveLabel="שמור ידיים"
          handsOnly
          onSave={p.onSave}
        />
      )}
    </div>
  )
}
