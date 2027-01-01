/** DoubleDummy progress, ratings and notes: saved per person on the server (table dd_progress). */
import { check, db } from './api'

export interface Progress {
  tries: number
  /** Seconds, when first solved. */
  seconds: number | null
  helped: boolean
  rating: number | null
  note: string | null
}
export const NEW: Progress = { tries: 0, seconds: null, helped: false, rating: null, note: null }
export type ProgressMap = Record<string, Progress>

/** Where the first version kept it, in this browser only. */
const OLD_KEY = 'doubledummy'
type OldProgress = { tries: number; time?: number; helped?: boolean; rating?: number; note?: string }

/** What this browser kept, joined with the server's row: the server's answers win, tries add up. */
export const joinOld = (o: OldProgress, s: Progress = NEW): Progress => ({
  tries: s.tries + o.tries,
  seconds: s.seconds ?? o.time ?? null,
  helped: s.helped || !!o.helped,
  rating: s.rating ?? o.rating ?? null,
  note: s.note ?? o.note?.slice(0, 2000) ?? null,
})

const upload = async (rows: ({ puzzle_id: string } & Partial<Progress>)[]) => check(await db().from('dd_progress').upsert(rows, { onConflict: 'user_id,puzzle_id' }))

/** Only the changed fields are sent, so a rating given on one device doesn't undo a solve on another. */
export const saveProgress = (id: string, change: Partial<Progress>) => upload([{ puzzle_id: id, ...change }])

export async function loadProgress(): Promise<ProgressMap> {
  const rows = check(await db().from('dd_progress').select('puzzle_id, tries, seconds, helped, rating, note')) as ({ puzzle_id: string } & Progress)[]
  const map: ProgressMap = Object.fromEntries(rows.map(({ puzzle_id, ...p }) => [puzzle_id, p]))
  let old: Record<string, OldProgress> = {}
  try {
    old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '{}')
  } catch {
    /* nothing readable was kept */
  }
  const ids = Object.keys(old)
  if (ids.length) {
    for (const id of ids) map[id] = joinOld(old[id], map[id])
    localStorage.removeItem(OLD_KEY)
    try {
      await upload(ids.map((id) => ({ puzzle_id: id, ...map[id] })))
    } catch (e) {
      localStorage.setItem(OLD_KEY, JSON.stringify(old)) // next time
      throw e
    }
  }
  return map
}
