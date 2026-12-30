import type { Board } from './board'
import type { BidQuestion, BidSolution } from './bidTraining'
import { supabase } from './supabase'

export type Grade = 'correct' | 'partial' | 'wrong'

export interface Homework {
  id: string
  coach_id: string
  title: string
  instructions: string
  due_date: string | null
  published: boolean
}

export interface Task {
  id: string
  homework_id: string
  /** 'bidding' = bidding training (lib/bidTraining.ts). */
  kind: 'question_set' | 'external' | 'bidding'
  title: string
  url: string | null
  instructions: string
  position: number
  /** Solutions open one question at a time (instead of all at the end of the SET). */
  reveal_per_question: boolean
  /** Daily challenge: how many days to do it (null = a regular task with one "done"). */
  target_count: number | null
}

export interface Question {
  id: string
  task_id: string
  position: number
  label: string
  prompt: string
  image_paths: string[]
  /** The question as data (hands, auction…); null = not converted yet. */
  board: Board | null
  /** A bidding training problem; missing in other sections. */
  bidding?: BidQuestion | null
}

export interface Answer {
  id: string
  question_id: string
  player_id: string
  answer: string
  grade: Grade | null
  grade_comment: string
  self_grade: Grade | null
  graded_at: string | null
  solution_viewed_at: string | null
  /** Bidding training: marks out of 10 for the call; null / missing elsewhere. */
  marks?: number | null
}

export interface Submission {
  homework_id: string
  player_id: string
  submitted_at: string | null
  feedback: string
  feedback_at: string | null
}

export interface Completion {
  task_id: string
  player_id: string
  done: boolean
  note: string
  done_at: string | null
  solutions_viewed_at: string | null
}

const gradePoints: Record<Grade, number> = { correct: 1, partial: 0.5, wrong: 0 }

/** Sections whose answers count in the homework's score. */
export const isScored = (t: { kind: string }) => t.kind !== 'external'

/** The grade that counts: the coach's if given, otherwise the player's self-grade. */
export const effectiveGrade = (a: Answer | undefined) => a?.grade ?? a?.self_grade ?? null

/** What an answer is worth, 0–1: by its grade, or by the marks of a bidding call. null = not rated. */
export const answerValue = (a: Answer | undefined) => {
  const g = effectiveGrade(a)
  return g ? gradePoints[g] : typeof a?.marks === 'number' ? a.marks / 10 : null
}

/**
 * Score of a group of questions (a SET or a whole homework) for one player.
 * stars: 0-5 in half steps, only meaningful when every question has a grade (complete).
 */
export function scoreOf(questionIds: string[], answerOf: (qid: string) => Answer | undefined) {
  const grades = questionIds.map((id) => answerValue(answerOf(id)))
  const graded = grades.filter((g) => g !== null).length
  const points = grades.reduce<number>((s, g) => s + (g ?? 0), 0)
  const total = questionIds.length
  return {
    total,
    graded,
    points,
    complete: total > 0 && graded === total,
    stars: total ? Math.round((points / total) * 10) / 2 : 0,
  }
}

export const gradeLabel: Record<Grade, string> = { correct: 'נכון', partial: 'חלקי', wrong: 'לא נכון' }

export const BUCKET = 'question-images'
export const imageUrl = (path: string) => supabase!.storage.from(BUCKET).getPublicUrl(path).data.publicUrl

export const db = () => supabase!

/** Throw on Supabase error so callers can show one message. */
export function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

/** Homework with its tasks and questions, sorted. */
export async function loadHomework(id: string) {
  const hw = check(await db().from('homeworks').select('*').eq('id', id).single()) as Homework
  const tasks = check(await db().from('tasks').select('*').eq('homework_id', id).order('position')) as Task[]
  const questions = tasks.length
    ? (check(
        await db()
          .from('questions')
          .select('*')
          .in(
            'task_id',
            tasks.map((t) => t.id),
          )
          .order('position'),
      ) as Question[])
    : []
  return { hw, tasks, questions }
}

export interface Solution {
  solution: string
  image_paths: string[]
  /** The solution's diagram as data (usually the full deal), read from its images. null = not converted. */
  board: Board | null
  /** Bidding training: marks, votes and comments. */
  bidding?: BidSolution | null
}

export const hasSolution = (s: Solution | undefined) => !!s && (!!s.solution.trim() || s.image_paths.length > 0)

/** Solutions visible to the current user (players: graded questions or revealed SETs – enforced by RLS). */
export async function loadSolutions(questionIds: string[]) {
  if (!questionIds.length) return new Map<string, Solution>()
  const rows = check(
    await db()
      .from('question_solutions')
      .select('*')
      .in('question_id', questionIds),
  ) as ({ question_id: string } & Solution)[]
  return new Map(
    rows.map((r) => [r.question_id, { solution: r.solution, image_paths: r.image_paths ?? [], board: r.board, bidding: r.bidding }]),
  )
}

export function statusOf(sub: Submission | undefined) {
  if (sub?.feedback_at) return 'נבדק'
  if (sub?.submitted_at) return 'הוגש'
  return 'לא הוגש'
}

/** Delete a homework (cascades to tasks, questions, answers) and its images in storage. */
export async function deleteHomework(id: string) {
  const { questions } = await loadHomework(id)
  const solutions = await loadSolutions(questions.map((q) => q.id))
  check(await db().from('homeworks').delete().eq('id', id))
  const paths = [...questions.flatMap((q) => q.image_paths), ...[...solutions.values()].flatMap((s) => s.image_paths)]
  if (paths.length) await db().storage.from(BUCKET).remove(paths)
}

export const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('he-IL') : '')
export const fmtDateTime = (d: string | null) =>
  d ? new Date(d).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : ''

/** A day the player marked doing a daily challenge (YYYY-MM-DD). */
export interface TaskDay {
  task_id: string
  player_id: string
  day: string
}

/** The days a homework's daily challenges can be marked on: previous due date → this due date, 7+ days. */
export async function loadChallengeWindow(hwId: string) {
  const rows = check(await db().rpc('challenge_window', { hw: hwId })) as { start_day: string; end_day: string }[]
  return rows[0] ? { start: rows[0].start_day, end: rows[0].end_day } : null
}

/** All dates from start to end (inclusive), as YYYY-MM-DD. */
export function daysBetween(start: string, end: string) {
  const out: string[] = []
  for (let d = new Date(start + 'T00:00:00Z'); d <= new Date(end + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1))
    out.push(d.toISOString().slice(0, 10))
  return out
}

/** Today on this device, as YYYY-MM-DD. */
export const todayStr = () => new Date().toLocaleDateString('en-CA')

/** A player's report about a question's board, with their fix (after = null: reported without fixing). */
export interface BoardFix {
  id: string
  question_id: string
  player_id: string
  note: string
  before: Board | null
  after: Board | null
  created_at: string
  reviewed_at: string | null
  profiles: { full_name: string; username: string } | null
}

export const playerName = (f: BoardFix) => f.profiles?.full_name || f.profiles?.username || 'שחקן'

/** Board reports the coach hasn't checked yet, for these questions (all the coach can see when omitted). */
export async function loadOpenBoardFixes(questionIds?: string[]) {
  let q = db()
    .from('board_fixes')
    .select('*, profiles(full_name, username)')
    .is('reviewed_at', null)
    .order('created_at')
  if (questionIds) {
    if (!questionIds.length) return [] as BoardFix[]
    q = q.in('question_id', questionIds)
  }
  const { data, error } = await q
  // Before migration 022 the table doesn't exist: no reports.
  if (error) console.warn('board_fixes:', error.message)
  return (data ?? []) as BoardFix[]
}
