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

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, { ok: (t: Record<string, number>) => void; fail: (e: Error) => void }>()
const cache = new Map<string, Promise<Record<string, number>>>()

function send(req: DdRequest) {
  if (!worker) {
    worker = new Worker(new URL('./dd.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<DdResponse>) => {
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if ('error' in e.data) w?.fail(new Error(e.data.error))
      else w?.ok(e.data.tricks)
    }
  }
  const id = nextId++
  return new Promise<Record<string, number>>((ok, fail) => {
    waiting.set(id, { ok, fail })
    worker!.postMessage({ id, req })
  })
}

const holdings = (cards: string[]) =>
  [...'SHDC'].map((s) =>
    cards
      .filter((c) => c[0] === s)
      .sort((a, b) => RANK_ORDER(a) - RANK_ORDER(b))
      .map((c) => c[1])
      .join(''),
  )

/**
 * Declarer's final trick count for each legal card of the player to move.
 * DDS lists one card per group of equal cards; the others get their group's value.
 */
export async function analyse(st: PlayState, contract: string, declarer: Seat): Promise<Record<string, number>> {
  const hands = {} as Record<Seat, string[]>
  for (const s of SEATS) hands[s] = holdings(st.left[s])
  const req: DdRequest = {
    hands,
    trick: st.current.map((p) => p.card),
    leader: st.current[0]?.seat ?? st.turn,
    trump: trumpOf(contract) ?? 'N',
  }
  const key = JSON.stringify(req)
  if (!cache.has(key)) cache.set(key, send(req))
  const raw = await cache.get(key)!.catch((e) => {
    cache.delete(key)
    throw e
  })

  const declarerSide = SEATS.indexOf(st.turn) % 2 === SEATS.indexOf(declarer) % 2
  const remaining = 13 - st.tricks.length
  const out: Record<string, number> = {}
  for (const c of legalCards(st)) {
    // Its group's head: the nearest higher card of the suit that DDS listed.
    const head = Object.keys(raw)
      .filter((k) => k[0] === c[0] && RANK_ORDER(k) <= RANK_ORDER(c))
      .sort((a, b) => RANK_ORDER(b) - RANK_ORDER(a))[0]
    if (head === undefined) continue
    const side = raw[head]
    out[c] = st.declarerTricks + (declarerSide ? side : remaining - side)
  }
  return out
}
