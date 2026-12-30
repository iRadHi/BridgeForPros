/** Matches: the server's functions (supabase/031_matches.sql), and a live table with its bots. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from './auth'
import { SEATS, nextSeat, type Seat, type Vul } from './board'
import { auctionResult, type FieldRow } from './bidding'
import type { HandLimits } from './auction'
import { readAuction } from './bidbot'
import { botBid } from './bidsim'
import { botCard } from './bot'
import { cardTricks, ddRequest } from './dd'
import { RANK_ORDER, cardsOf, legalCards, replay, type Hands, type PlayState } from './play'
import { supabase } from './supabase'
import { Snd } from './sound'

export type Mode = 'online' | 'turns' | 'solo'
export type Scoring = 'imp' | 'mp'
export const modeName: Record<Mode, string> = { online: 'אונליין יחד', turns: 'שולחן משותף בתורות', solo: 'לבד מול בוטים' }

export interface MatchPlayer {
  id: string
  name: string
  status: 'invited' | 'accepted' | 'declined'
  seat: Seat | null
  table: number
}
interface MatchBase {
  id: string
  title: string
  mode: Mode
  scoring: Scoring
  bidding: 'full' | 'contract'
  n_boards: number
  deadline: string | null
  started_at: string | null
  created_at: string
  creator: string
  mine: boolean
  access: 'player' | 'watch'
  players: MatchPlayer[]
}
export interface MatchRow extends MatchBase {
  my_status: MatchPlayer['status'] | null
  done: number
  my_turn: boolean
  imps: number | null
  mp: number | null
}
export interface MatchTableRow {
  id: string
  n: number
  table: number
  owner: string | null
  seats: Record<Seat, string | null>
  status: 'bidding' | 'play' | 'done'
  mine: Seat | null
  turn: Seat | null
  // Only once the caller may see the result:
  contract?: string
  declarer?: Seat | null
  tricks?: number | null
  score?: number
  imps?: number
  mp?: number
}
export interface MatchState extends MatchBase {
  tables: MatchTableRow[]
}
export interface StatRow {
  table: string
  match: string
  title: string
  mode: Mode
  n: number
  at: string
  seat: Seat
  role: 'declarer' | 'dummy' | 'defender' | 'pass'
  contract: string
  declarer: Seat | null
  tricks: number | null
  imps: number
  mp: number
  partner: string | null
}
export interface Leader {
  id: string
  name: string
  boards: number
  imps: number
  mp: number
}
export interface TableState {
  id: string
  match: string
  title: string
  mode: Mode
  scoring: Scoring
  bidding: 'full' | 'contract'
  boards: number
  n: number
  v: number
  me: Seat | null
  dealer: Seat
  vul: Vul
  status: 'bidding' | 'play' | 'done'
  turn: Seat | null
  calls: string[]
  /** Explanations by the call's index – the server leaves out partner's. */
  alerts: Record<string, string>
  cards: string[]
  contract: string | null
  declarer: Seat | null
  tricks: number | null
  score: number | null
  imps: number | null
  mp: number | null
  claimed: boolean
  claim: { seat: Seat; tricks: number; ok: Seat[] } | null
  undo: { seat: Seat; to: number } | null
  /** Seconds since the last action. */
  idle: number
  covered: Seat[]
  players: Record<Seat, { id: string; name: string } | null>
  /** The hands I may see (as dealt). */
  hands: Partial<Hands>
  /** The bots' hands, for playing them – never shown. */
  bots: Partial<Hands> | null
  field: FieldRow[] | null
  /** How many of the field's tables played here, in the app. */
  field_ours?: number
  event: string | null
  played_on: string | null
}

export async function call<T>(fn: string, args: object = {}): Promise<T> {
  const { data, error } = await supabase!.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
/** Tell people about an invitation or that it's their turn (the server decides whom). */
export const notifyMatch = (body: { match_id: string } | { table_id: string }) =>
  void supabase!.functions.invoke('send-push', { body }).catch(() => {})

export const partnerOf = (s: Seat) => nextSeat(nextSeat(s))
export const sameSide = (a: Seat, b: Seat) => SEATS.indexOf(a) % 2 === SEATS.indexOf(b) % 2
/** The seat that decides for the seat to move: dummy's cards are declarer's. */
export const controller = (s: TableState): Seat | null =>
  s.status === 'play' && s.declarer && s.turn === partnerOf(s.declarer) ? s.declarer : s.turn
export const isBotSeat = (s: TableState, seat: Seat) => !s.players[seat] || s.covered.includes(seat)
/** A result from a seat's side. */
export const forSeat = (seat: Seat | null, nsValue: number, percent = false) =>
  !seat || seat === 'N' || seat === 'S' ? nsValue : percent ? 100 - nsValue : -nsValue

/**
 * A full deal around the hands known here: the cards an unknown hand played are its own, the rest is
 * filled in anyhow. The play bot deals the cards its seat can't see again, so it learns nothing from this.
 */
export function fillDeal(known: Partial<Hands>, seats: Seat[], cards: string[]): Hands {
  const used = new Set(SEATS.flatMap((s) => (known[s] ? cardsOf(known[s]!) : [])))
  const own = Object.fromEntries(SEATS.map((s) => [s, [] as string[]])) as Record<Seat, string[]>
  cards.forEach((c, i) => {
    if (known[seats[i]]) return
    own[seats[i]].push(c)
    used.add(c)
  })
  const free = [...'SHDC'].flatMap((s) => [...'AKQJT98765432'].map((r) => s + r)).filter((c) => !used.has(c))
  const out = {} as Hands
  for (const s of SEATS) {
    if (known[s]) out[s] = known[s]!
    else {
      const all = [...own[s], ...free.splice(0, 13 - own[s].length)].sort((a, b) => RANK_ORDER(a) - RANK_ORDER(b))
      out[s] = [...'SHDC'].map((u) => all.filter((c) => c[0] === u).map((c) => c[1]).join('')) // prettier-ignore
    }
  }
  return out
}

/** The play so far. Hands nobody here may see hold made-up cards (see fillDeal). */
export function playOf(s: TableState, withBots = false): PlayState | null {
  if (!s.contract || !s.declarer || s.status === 'bidding') return null
  const any = { N: [], E: [], S: [], W: [] } as unknown as Hands
  for (const q of SEATS) any[q] = ['', '', '', '']
  const known = withBots ? { ...s.bots, ...s.hands } : s.hands
  // Who played what doesn't depend on the hands.
  const st = replay({ hands: any, random: [], fromSolution: [] }, s.contract, s.declarer, s.cards)
  const seats = [...st.tricks.flatMap((t) => t.cards), ...st.current].map((p) => p.seat)
  return replay({ hands: fillDeal(known, seats, s.cards), random: [], fromSolution: [] }, s.contract, s.declarer, s.cards)
}

/** The table after a call or a card, before the server confirms it. */
/** What each hand showed in the auction, by the convention card, a point wide either way. */
function shownBy(s: TableState): Partial<Record<Seat, HandLimits>> {
  const { shown } = readAuction(s.dealer, s.calls)
  return Object.fromEntries(SEATS.map((x) => [x, { hcp: [shown[x].min - 1, shown[x].max + 1], min: shown[x].len, max: shown[x].cap }]))
}

function advance(s: TableState, kind: 'call' | 'card', x: string, alert?: string): TableState {
  if (kind === 'call') {
    const calls = [...s.calls, x]
    const alerts = alert ? { ...s.alerts, [s.calls.length]: alert } : s.alerts
    const r = auctionResult(s.dealer, calls)
    if (r?.contract) return { ...s, v: s.v + 1, calls, alerts, status: 'play', contract: r.contract, declarer: r.declarer, turn: nextSeat(r.declarer!) }
    return { ...s, v: s.v + 1, calls, alerts, turn: r ? null : nextSeat(s.turn!) }
  }
  const next = { ...s, v: s.v + 1, cards: [...s.cards, x] }
  // Dummy goes down with the lead: a bot's hand is known here already.
  const dummy = partnerOf(s.declarer!)
  if (next.cards.length === 1 && s.bots?.[dummy]) next.hands = { ...s.hands, [dummy]: s.bots[dummy] }
  const st = playOf(next)!
  return { ...next, turn: st.done ? null : st.turn }
}

/** Would perfect play for both sides give the claiming side these tricks? null = a hand isn't known here. */
async function claimHolds(s: TableState): Promise<boolean | null> {
  const known = { ...s.bots, ...s.hands }
  if (!SEATS.every((q) => known[q]) || !s.claim) return null
  const st = playOf(s, true)!
  const best = Math.max(...Object.values(await cardTricks(ddRequest(st, st.left, s.contract!), legalCards(st))))
  const theirs = sameSide(st.turn, s.claim.seat) ? best : 13 - st.tricks.length - best
  return s.claim.tricks <= theirs
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A table, live. My own moves show at once and are saved in order; everyone at the table hears of each
 * change by a broadcast (and by asking again every few seconds, should that fail). One browser at the
 * table plays the bots: the first person present, clockwise from North.
 */
export function useTable(id: string | null) {
  const { profile } = useAuth()
  const [state, setState] = useState<TableState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [present, setPresent] = useState<Seat[] | null>(null)
  const latest = useRef<TableState | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const pending = useRef(0)
  const ch = useRef<RealtimeChannel | null>(null)
  /** The table on screen; null once it is left. */
  const here = useRef<string | null>(null)

  const show = useCallback((s: TableState) => {
    latest.current = s
    setState(s)
  }, [])
  const refresh = useCallback(async () => {
    if (!id) return
    const s = await call<TableState>('table_state', { p_table: id })
    // Moves still on their way are newer than what the server just said.
    if (here.current !== id || pending.current || (latest.current?.id === s.id && latest.current.v > s.v)) return
    if (latest.current?.id !== s.id || latest.current.v !== s.v || latest.current.status !== s.status) show(s)
    else latest.current = { ...latest.current, idle: s.idle }
  }, [id, show])

  useEffect(() => {
    latest.current = null
    here.current = id
    setState(null)
    setError(null)
    if (!id) return
    refresh().catch((e) => setError(e.message))
    return () => {
      here.current = null
    }
  }, [id, refresh])

  const me = state?.me ?? null
  const mode = state?.mode
  const live = !!state && state.status !== 'done'
  useEffect(() => {
    if (!id || !live || mode === 'solo') return
    const c = supabase!.channel('table-' + id, { config: { presence: { key: me ?? 'watch-' + profile?.id } } })
    ch.current = c
    c.on('broadcast', { event: 'v' }, () => refresh().catch(() => {}))
      .on('presence', { event: 'sync' }, () => setPresent(SEATS.filter((s) => s in c.presenceState())))
      .subscribe((st) => st === 'SUBSCRIBED' && c.track({ at: Date.now() }))
    const timer = setInterval(() => refresh().catch(() => {}), 4000)
    return () => {
      clearInterval(timer)
      ch.current = null
      setPresent(null)
      supabase!.removeChannel(c)
    }
  }, [id, live, mode, me, refresh, profile?.id])

  /** Save a change: after those before it; what the server refuses is taken back. */
  const save = useCallback(
    (fn: string, args: object, reload: boolean) => {
      pending.current++
      const run = queue.current.then(async () => {
        let bad: string | null = null
        try {
          await call(fn, { p_table: id, ...args })
          ch.current?.send({ type: 'broadcast', event: 'v', payload: {} })
        } catch (e) {
          bad = (e as Error).message
        }
        pending.current--
        if (bad) {
          // Someone was quicker, or the move wasn't allowed: show what the server has.
          if (bad !== 'stale') setError(bad)
          else if (fn === 'table_claim' || fn === 'table_undo') setError('השולחן התקדם בינתיים – נסו שוב')
          if (!pending.current) latest.current = null
        }
        if ((bad || reload) && !pending.current)
          await refresh().catch((e) => {
            setError(e.message)
            // No connection: keep asking, or the table would stay frozen.
            const again = () => here.current === id && refresh().then(() => setError(null), () => setTimeout(again, 3000))
            setTimeout(again, 3000)
          })
      })
      queue.current = run
      return run
    },
    [id, refresh],
  )

  const act = useCallback(
    (kind: 'call' | 'card', x: string, alert?: string) => {
      const s = latest.current
      if (!s || s.claim || s.undo) return
      if (controller(s) === s.me) setError(null) // a message stays while the bots play
      const next = advance(s, kind, x, alert)
      show(next)
      const reload = s.mode !== 'solo' || next.status !== s.status || next.turn === null || next.cards.length === 1
      const saved = save(kind === 'call' ? 'table_call' : 'table_play', { p_v: s.v, ...(kind === 'call' ? { p_call: x, p_alert: alert ?? null } : { p_card: x }) }, reload)
      if (s.mode === 'turns') saved.then(() => notifyMatch({ table_id: s.id }))
    },
    [save, show],
  )
  const ask = useCallback(
    (fn: 'table_claim' | 'table_undo' | 'table_answer', args: { p_tricks?: number; p_ok?: boolean } = {}) => {
      const s = latest.current
      const saved = save(fn, { p_v: s?.v ?? null, ...args }, true)
      // A claim, and its refusal, show at once: no bot plays a card while the claim is on its way.
      if (s?.me && fn === 'table_claim' && !s.claim && !s.undo) show({ ...s, v: s.v + 1, claim: { seat: s.me, tricks: args.p_tricks!, ok: [] } })
      if (s?.claim && fn === 'table_answer' && !args.p_ok) show({ ...s, v: s.v + 1, claim: null })
      return saved.then(() => {
        if (latest.current?.mode === 'turns') notifyMatch({ table_id: latest.current.id })
      })
    },
    [save, show],
  )
  const cover = useCallback(() => save('table_cover', {}, true), [save])
  const back = useCallback(() => save('table_back', {}, true), [save])

  // ---- the bots at this table ----
  const drives = !!me && (mode === 'solo' || !present?.length || present[0] === me)
  const seat = state ? controller(state) : null
  const botMoves = !!state && live && drives && !!seat && seat !== me && isBotSeat(state, seat) && !!state.bots?.[seat] && !state.claim && !state.undo
  useEffect(() => {
    if (!botMoves || !state) return
    let on = true
    const started = Date.now()
    // A finished trick stays on the table for a moment before the next lead.
    const pace = state.status === 'bidding' ? 650 : state.cards.length && state.cards.length % 4 === 0 ? 1500 : 700
    ;(async () => {
      let move: () => void
      if (state.status === 'bidding') {
        const b = await botBid(state.bots![seat!]!, state.dealer, state.calls, state.vul)
        move = () => act('call', b.call, b.alert)
      } else {
        const board = { hands: {}, dealer: state.dealer, vul: state.vul, auction: state.calls, contract: state.contract!, declarer: state.declarer, lead: '', text: '', source: 'manual' as const }
        const card = await botCard(playOf(state, true)!, state.contract!, state.declarer!, board, state.bidding === 'full' ? shownBy(state) : undefined)
        move = () => act('card', card)
      }
      await wait(Math.max(0, pace - (Date.now() - started)))
      if (on && latest.current?.v === state.v) move()
    })().catch((e) => on && setError('הבוט נתקע: ' + (e as Error).message))
    return () => {
      on = false
    }
  }, [botMoves, state, seat, act])

  // A claim against two bots: they agree when the tricks are there with best play.
  const claim = state?.claim
  const botsAnswer = !!state && drives && !!claim && SEATS.filter((s) => !sameSide(s, claim.seat)).every((s) => isBotSeat(state, s))
  useEffect(() => {
    if (!botsAnswer || !state) return
    let on = true
    Promise.all([claimHolds(state), wait(900)])
      .then(([ok]) => {
        if (!on) return
        if (!ok) {
          Snd.wrong()
          setError(ok === null ? 'הבוטים לא יכולים לבדוק את ה-Claim – המשיכו לשחק' : 'ה-Claim נדחה: הלקיחות לא מובטחות')
        }
        ask('table_answer', { p_ok: !!ok })
      })
      .catch(() => void (on && ask('table_answer', { p_ok: false })))
    return () => {
      on = false
    }
  }, [botsAnswer, state, ask])

  return { state, error, setError, act, ask, cover, back, present, latest }
}
