/**
 * Double-dummy analysis of a position (see dd.worker.ts): for every legal card of the player to move,
 * the tricks the declarer will end with if that card is played and everyone plays perfectly after.
 */
import { SEATS, type Seat } from './board'
import { RANK_ORDER, legalCards, trumpOf, type PlayState } from './play'

export interface DdRequest {
  /** Cards still held, as holdings ♠.♥.♦.♣ (current trick's cards excluded). */
  hands: Record<Seat, string[]>
  /** Cards already played to the current trick (0–3). */
  trick: string[]
  /** Who led the current trick. */
  leader: Seat
  trump: string
}
export type DdResponse = { id: number; tricks: Record<string, number> } | { id: number; error: string }

/** A few workers, so the bot's many solves run side by side. */
const POOL = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1))
const workers: Worker[] = []
let nextWorker = 0
let nextId = 0
const waiting = new Map<number, { ok: (t: Record<string, number>) => void; fail: (e: Error) => void }>()
const cache = new Map<string, Promise<Record<string, number>>>()

function send(req: DdRequest) {
  if (!workers.length)
    for (let i = 0; i < POOL; i++) {
      const w = new Worker(new URL('./dd.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<DdResponse>) => {
        const p = waiting.get(e.data.id)
        waiting.delete(e.data.id)
        if ('error' in e.data) p?.fail(new Error(e.data.error))
        else p?.ok(e.data.tricks)
      }
      workers.push(w)
    }
  const id = nextId++
  const w = workers[nextWorker++ % workers.length]
  return new Promise<Record<string, number>>((ok, fail) => {
    waiting.set(id, { ok, fail })
    w.postMessage({ id, req })
  })
}

export const holdings = (cards: string[]) =>
  [...'SHDC'].map((s) =>
    cards
      .filter((c) => c[0] === s)
      .sort((a, b) => RANK_ORDER(a) - RANK_ORDER(b))
      .map((c) => c[1])
      .join(''),
  )

/**
 * Tricks the side to move takes from the current trick on, for each of these legal cards.
 * DDS lists one card per group of equal cards; the others get their group's value.
 */
export async function cardTricks(req: DdRequest, legal: string[]): Promise<Record<string, number>> {
  const key = JSON.stringify(req)
  if (!cache.has(key)) {
    if (cache.size > 2000) cache.clear()
    cache.set(key, send(req))
  }
  const raw = await cache.get(key)!.catch((e) => {
    cache.delete(key)
    throw e
  })
  const out: Record<string, number> = {}
  for (const c of legal) {
    // Its group's head: the nearest higher card of the suit that DDS listed.
    const head = Object.keys(raw)
      .filter((k) => k[0] === c[0] && RANK_ORDER(k) <= RANK_ORDER(c))
      .sort((a, b) => RANK_ORDER(b) - RANK_ORDER(a))[0]
    if (head !== undefined) out[c] = raw[head]
  }
  return out
}

/** The position as DDS wants it, with these cards still held. */
export const ddRequest = (st: PlayState, left: Record<Seat, string[]>, contract: string): DdRequest => {
  const hands = {} as Record<Seat, string[]>
  for (const s of SEATS) hands[s] = holdings(left[s])
  return {
    hands,
    trick: st.current.map((p) => p.card),
    leader: st.current[0]?.seat ?? st.turn,
    trump: trumpOf(contract) ?? 'N',
  }
}

/** Declarer's final trick count for each legal card of the player to move. */
export async function analyse(st: PlayState, contract: string, declarer: Seat): Promise<Record<string, number>> {
  const side = await cardTricks(ddRequest(st, st.left, contract), legalCards(st))
  const declarerSide = SEATS.indexOf(st.turn) % 2 === SEATS.indexOf(declarer) % 2
  const remaining = 13 - st.tricks.length
  const out: Record<string, number> = {}
  for (const [c, t] of Object.entries(side)) out[c] = st.declarerTricks + (declarerSide ? t : remaining - t)
  return out
}
