// @vitest-environment node
/** The match functions (supabase/031_matches.sql) on a local Postgres (PGlite), against the app's own bridge rules. */
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { SEATS, nextSeat, type Seat, type Vul } from './board'
import { auctionOver, auctionResult, isLegalCall, versusField } from './bidding'
import { botCall } from './bidbot'
import { legalCards, replay, scoreResult, type Hands } from './play'

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`
const [A, B, C, D, COACH, OTHER] = [1, 2, 3, 4, 5, 6].map(id)
const db = new PGlite()
const sql = (f: string) => readFileSync(new URL(`../../supabase/${f}`, import.meta.url), 'utf8')

/** Call a function as a signed-in user, with that user's rights. */
async function as(user: string, fn: string, ...args: unknown[]) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [user])
    await tx.exec('set local role authenticated')
    const r = await tx.query<{ r: unknown }>(`select ${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`, args)
    return r.rows[0].r as never
  })
}
interface State { [k: string]: unknown; v: number; me: Seat | null; turn: Seat; status: string; calls: string[]; cards: string[]; contract: string; declarer: Seat; hands: Hands; bots: Partial<Hands> | null; score: number; tricks: number; imps: number; mp: number; alerts: Record<string, string>; vul: Vul; dealer: Seat } // prettier-ignore
const state = (u: string, t: string): Promise<State> => as(u, 'table_state', t)

let deals: { id: number; hands: Hands; dealer: Seat; vul: Vul; contract: string; declarer: Seat; auction: string[] }[] = []
const FIELD = [['4S', 'S', 10, 420, 6], ['3N', 'N', 8, -50, 3], ['P', '', 0, 0, 1], ['4HX', 'E', 7, 500, 12]] as never[]

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create publication supabase_realtime;
    grant usage on schema public, auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table profiles (id uuid primary key, username text, full_name text default '', role text default 'player', coach_id uuid);
    create function my_role() returns text language sql stable security definer as $$ select role from public.profiles where id = auth.uid() $$;
    create function is_admin() returns boolean language sql stable security definer as $$ select public.my_role() = 'admin' $$;
    create function is_my_player(p uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.profiles where id = p and coach_id = auth.uid()) $$;
    insert into profiles values ('${A}','a','Anat','player','${COACH}'),('${B}','b','Boaz','player','${COACH}'),('${C}','c','Carmel','player',null),('${D}','d','Dan','player',null),('${COACH}','k','Coach','coach',null),('${OTHER}','o','Other','coach',null)`)
  await db.exec(sql('030_boards.sql'))
  await db.exec(sql('031_matches.sql'))
  await db.exec(sql('031_matches.sql')) // can be run again
  // Random deals (fixed seed); contract and auction by the bot, for the ready-made-contract matches.
  let x = 12345
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647
  for (let i = 1; deals.length < 60; i++) {
    const deck = [...'SHDC'].flatMap((s) => [...'AKQJT98765432'].map((r) => s + r))
    for (let k = 51; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [deck[k], deck[j]] = [deck[j], deck[k]] } // prettier-ignore
    const hands = Object.fromEntries(SEATS.map((s, k) => [s, [...'SHDC'].map((u) => [...'AKQJT98765432'].filter((r) => deck.slice(k * 13, k * 13 + 13).includes(u + r)).join(''))])) as Hands // prettier-ignore
    const dealer = SEATS[i % 4]
    const vul = (['none', 'ns', 'ew', 'all'] as const)[(i >> 2) % 4]
    const calls: string[] = []
    while (!auctionOver(calls)) calls.push(botCall(hands[SEATS[(SEATS.indexOf(dealer) + calls.length) % 4]], dealer, calls, vul).call)
    const r = auctionResult(dealer, calls)!
    if (r.contract) deals.push({ id: i, hands, dealer, vul, contract: r.contract, declarer: r.declarer!, auction: calls.slice(0, -3) })
  }
  for (const d of deals) {
    await db.query('insert into boards values ($1,$2,$3,$4,$5,$6,$7)', [d.id, d.hands, d.dealer, d.vul, d.contract, d.declarer, JSON.stringify(d.auction)])
    await db.query('insert into board_results values ($1,$2,$3)', [d.id, 22, JSON.stringify([...FIELD, [d.contract, d.declarer, 9, 140, 2]])])
  }
}, 60_000)

const boardOf = async (t: string) => deals.find((d) => d.id === boardIds.get(t))!
const boardIds = new Map<string, number>()
async function table(user: string, match: string, n: number) {
  const t: string = await as(user, 'open_table', match, n)
  const r = await db.query<{ b: number }>('select mb.board_id b from match_boards mb join match_tables t on t.match_id = mb.match_id and t.n = mb.n where t.id = $1', [t])
  boardIds.set(t, r.rows[0].b)
  return t
}
const create = (u: string, mode: string, players: object[], o: { bidding?: string; boards?: number } = {}): Promise<string> =>
  as(u, 'create_match', 'Test', mode, 'imp', o.bidding ?? 'full', o.boards ?? 1, null, JSON.stringify(players))

/** Play the table out: every call by the bot, every card a random legal one; `act` says who acts for a seat. */
async function playOut(t: string, act: (seat: Seat, s: State) => string, stopAt = 99) {
  const d = await boardOf(t)
  let x = d.id
  for (;;) {
    let s = await state(act('S', {} as State), t)
    if (s.status === 'done' || s.cards.length >= stopAt) return s
    const u = act(s.turn, s)
    if (s.status === 'bidding') await as(u, 'table_call', t, s.v, botCall(d.hands[s.turn], d.dealer, s.calls, d.vul).call)
    else {
      const st = replay({ hands: d.hands, random: [], fromSolution: [] }, s.contract, s.declarer, s.cards)
      expect(st.turn).toBe(s.turn)
      const legal = legalCards(st)
      const off = st.left[st.turn].find((c) => !legal.includes(c))
      if (off) await expect(as(u, 'table_play', t, s.v, off)).rejects.toThrow('חובה לשרת')
      x = (x * 16807) % 2147483647
      await as(u, 'table_play', t, s.v, legal[x % legal.length])
    }
  }
}
async function checkResult(t: string, s: State, sameContract = false) {
  const d = await boardOf(t)
  // The tournament's tables, and the other tables that finished this board here.
  const ours = await db.query<{ r: never }>(`select jsonb_build_array(t.contract, t.declarer, t.tricks, t.score, 1) r from match_tables t join match_boards mb on mb.match_id = t.match_id and mb.n = t.n
    join matches m on m.id = t.match_id where t.status = 'done' and t.id <> $1 and mb.board_id = $2 and ($3 or m.bidding = 'full')`, [t, d.id, sameContract]) // prettier-ignore
  const field = ([...FIELD, [d.contract, d.declarer, 9, 140, 2], ...ours.rows.map((q) => q.r)] as never[]).filter((r) => !sameContract || (r[0] === d.contract && r[1] === d.declarer))
  const st = replay({ hands: d.hands, random: [], fromSolution: [] }, s.contract, s.declarer, s.cards)
  if (st.done) expect(s.tricks).toBe(st.declarerTricks)
  const mine = scoreResult(s.contract, s.declarer, d.vul, s.tricks).score * ('NS'.includes(s.declarer) ? 1 : -1)
  expect(s.score).toBe(mine)
  const f = versusField(mine, field)
  expect(s.imps).toBeCloseTo(f.imps, 1)
  expect(s.mp).toBeCloseTo(f.mp, 0)
}

describe('matches in SQL', () => {
  it('judges calls, contracts, scores and IMPs like the app', async () => {
    let x = 99
    const rnd = (n: number) => (x = (x * 16807) % 2147483647) % n
    const all = ['P', 'P', 'P', 'X', 'XX', ...[1, 2, 3, 4, 5, 6, 7].flatMap((l) => [...'CDHSN'].map((s) => l + s))]
    const rows: [string[], string][] = []
    for (let i = 0; i < 400; i++) {
      const calls: string[] = []
      for (let k = 0; k < rnd(14); k++) { const c = all[rnd(all.length)]; if (isLegalCall(calls, c)) calls.push(c) } // prettier-ignore
      rows.push([calls, all[rnd(all.length)]])
    }
    for (const [calls, c] of rows) {
      const r = await db.query<{ l: boolean; o: boolean; k: string; d: Seat | null }>(`select br_legal_call($1,$2) l, br_auction_over($1) o, k.contract k, k.declarer d from br_contract('E',$1) k`, [calls, c])
      expect([calls, c, r.rows[0].l]).toEqual([calls, c, isLegalCall(calls, c)])
      expect([calls, r.rows[0].o]).toEqual([calls, auctionOver(calls)])
      const q = auctionResult('E', calls)
      if (q) expect([r.rows[0].k, r.rows[0].d]).toEqual([q.contract, q.declarer])
    }
    const bad: unknown[] = []
    for (const c of all.slice(5)) for (const m of ['', 'X', 'XX']) for (const vul of ['none', 'ns'] as const) {
      const r = await db.query<{ s: number[] }>(`select array(select br_score($1,'N',$2,t) from generate_series(0,13) t) s`, [c + m, vul]) // prettier-ignore
      r.rows[0].s.forEach((s, t) => s !== scoreResult(c + m, 'N', vul, t).score && bad.push([c + m, vul, t, s]))
    }
    expect(bad).toEqual([])
  })

  it('solo: plays a board to the end and scores it; hides what it should', async () => {
    const m = await create(A, 'solo', [{ user: A }, { user: B }], { boards: 2 })
    const t = await table(A, m, 1)
    const s0 = await state(A, t)
    expect(Object.keys(s0.hands)).toEqual(['S'])
    expect(Object.keys(s0.bots!).sort()).toEqual(['E', 'N', 'W'])
    expect(s0.field).toBeNull()
    await expect(state(B, t)).rejects.toThrow('אין גישה')
    await expect(as(A, 'open_table', m, 2)).rejects.toThrow('הבורד הקודם')
    const s = await playOut(t, () => A)
    await checkResult(t, s)
    expect(s.field).toBeTruthy()
    // B hasn't played it: the result stays hidden, and so does the table.
    await as(B, 'answer_match', m, true)
    const seenByB = (await as(B, 'match_state', m)) as { tables: { score?: number }[] }
    expect(seenByB.tables[0].score).toBeUndefined()
    await expect(state(B, t)).rejects.toThrow('אין גישה')
    await playOut(await table(B, m, 1), () => B)
    expect(((await as(B, 'match_state', m)) as { tables: { score?: number }[] }).tables[0].score).toBe(s.score)
    await expect(state(B, t)).resolves.toBeTruthy()
    // The coach of these players looks on, a stranger doesn't.
    expect(Object.keys((await state(COACH, t)).hands)).toHaveLength(4)
    await expect(state(OTHER, t)).rejects.toThrow('אין גישה')
    expect(await as(A, 'match_stats', A)).toHaveLength(1)
    await expect(as(C, 'match_stats', A)).rejects.toThrow('אין גישה')
  }, 60_000)

  it('many boards against the app rules', async () => {
    const m = await create(C, 'solo', [{ user: C }], { boards: 12 })
    for (let n = 1; n <= 12; n++) {
      const t = await table(C, m, n)
      const s = await playOut(t, () => C)
      await checkResult(t, s)
    }
  }, 60_000)

  it('our results join the field, and everyone is scored again', async () => {
    const m = await create(A, 'solo', [{ user: A }, { user: B }])
    await as(B, 'answer_match', m, true)
    const ta = await table(A, m, 1)
    const before = await playOut(ta, () => A)
    const tables = (s: State) => (s.field as unknown as number[][]).reduce((n, r) => n + r[4], 0)
    const tb = await table(B, m, 1)
    const b = await playOut(tb, () => B)
    const after = await state(A, ta)
    expect([tables(after), after.field_ours]).toEqual([tables(before) + 1, (before.field_ours as number) + 1])
    expect(tables(b)).toBe(tables(after))
    await checkResult(ta, after)
    await checkResult(tb, b)
  }, 60_000)

  it('boards come at random, again only when all were had', async () => {
    const ids = async (m: string) => (await db.query<{ b: number }>('select board_id b from match_boards where match_id = $1', [m])).rows.map((r) => r.b)
    const first = await ids(await create(OTHER, 'solo', [{ user: OTHER }], { boards: 32 }))
    const second = await ids(await create(OTHER, 'solo', [{ user: OTHER }], { boards: 32 }))
    expect(new Set([...first, ...second]).size).toBe(60) // 28 new ones, and only then 4 repeats
    expect([...first].sort((a, b) => a - b)).not.toEqual(first)
  })

  it('ready-made contract: starts at the lead, compared with the same contract', async () => {
    const m = await create(D, 'solo', [{ user: D }], { bidding: 'contract', boards: 12 })
    for (let n = 1; n <= 12; n++) {
      const t = await table(D, m, n)
      const d = await boardOf(t)
      const s0 = await state(D, t)
      expect([s0.status, s0.contract, s0.declarer, s0.turn]).toEqual(['play', d.contract, d.declarer, nextSeat(d.declarer)])
      await checkResult(t, await playOut(t, () => D), true)
    }
  }, 60_000)

  it('shared table: seats, turns, hidden hands, alerts, claim and undo', async () => {
    const m = await create(A, 'online', [{ user: A, seat: 'S' }, { user: B, seat: 'W' }, { user: C, seat: 'N' }])
    await expect(as(A, 'open_table', m, 1)).rejects.toThrow('עוד לא התחיל')
    await as(B, 'answer_match', m, true)
    await as(C, 'answer_match', m, true)
    const t = await table(A, m, 1)
    expect(await as(B, 'open_table', m, 1)).toBe(t)
    const who = { S: A, W: B, N: C, E: A } as Record<Seat, string>
    let s = await state(A, t)
    expect(Object.keys(s.bots!)).toEqual(['E']) // the people's hands never leave the server
    const wrong = s.turn === 'S' ? B : s.turn === 'E' ? null : A
    if (wrong) await expect(as(wrong, 'table_call', t, s.v, 'P')).rejects.toThrow('לא תורך')
    // An alert by North or South: partner doesn't see it, West does.
    while (!'NS'.includes(s.turn)) { await as(who[s.turn], 'table_call', t, s.v, 'P'); s = await state(A, t) } // prettier-ignore
    const alerter = s.turn
    const idx = String(s.calls.length)
    await as(who[alerter], 'table_call', t, s.v, '2C', 'strong')
    await expect(as(who[alerter], 'table_call', t, s.v, '2D')).rejects.toThrow('stale')
    expect((await state(B, t)).alerts).toEqual({ [idx]: 'strong' })
    expect((await state(who[alerter], t)).alerts).toEqual({ [idx]: 'strong' })
    expect((await state(who[alerter === 'N' ? 'S' : 'N'], t)).alerts).toEqual({})
    // Undo of the call: only the opponents agree.
    s = await state(who[alerter], t)
    await as(who[alerter], 'table_undo', t, s.v)
    await expect(as(who[alerter === 'N' ? 'S' : 'N'], 'table_answer', t, s.v + 1, true)).rejects.toThrow('רק היריבים')
    await as(B, 'table_answer', t, s.v + 1, true)
    s = await state(A, t)
    expect([s.calls.length, s.turn, s.alerts]).toEqual([Number(idx), alerter, {}])
    // Bid on by the bot's choice, play six cards.
    const acts = (seat: Seat, q: State) => who[q.status === 'play' && seat === nextSeat(nextSeat(q.declarer)) ? q.declarer : seat]
    s = await playOut(t, acts, 6)
    if (s.status === 'done') return
    const dummy = nextSeat(nextSeat(s.declarer))
    for (const u of [A, B, C]) {
      const q = await state(u, t)
      expect(Object.keys(q.hands).sort()).toEqual([...new Set([q.me!, dummy])].sort())
    }
    // Chat: the coach only after the board.
    await as(A, 'send_match_message', m, 'hi')
    await expect(as(COACH, 'send_match_message', m, 'psst')).rejects.toThrow('אחרי שהבורד')
    // West claims (unless dummy): both people opposite must agree.
    if (dummy !== 'W') {
      await as(B, 'table_claim', t, s.v, 3)
      await expect(as(who[s.turn], 'table_play', t, s.v + 1, 'SA')).rejects.toThrow('אי אפשר לשחק')
      await as(A, 'table_answer', t, s.v + 1, true)
      expect((await state(A, t)).status).toBe('play')
      await as(C, 'table_answer', t, s.v + 2, true)
      const end = await state(A, t)
      const before = replay({ hands: (await boardOf(t)).hands, random: [], fromSolution: [] }, s.contract, s.declarer, s.cards)
      expect(end.tricks).toBe(before.declarerTricks + ('EW'.includes(s.declarer) ? 3 : 12 - 3))
      await checkResult(t, end)
      await as(COACH, 'send_match_message', m, 'nice')
    }
  }, 60_000)

  it('someone away: a bot covers after three minutes, until they return', async () => {
    const m = await create(A, 'online', [{ user: A, seat: 'S' }, { user: B, seat: 'N' }])
    await as(B, 'answer_match', m, true)
    const t = await table(A, m, 1)
    let s = await state(A, t)
    while (s.turn !== 'N') { await as(A, 'table_call', t, s.v, 'P'); s = await state(A, t) } // prettier-ignore
    await expect(as(A, 'table_cover', t)).rejects.toThrow('3 דקות')
    await db.query(`update match_tables set turn_at = now() - interval '4 minutes' where id = $1`, [t])
    await as(A, 'table_cover', t)
    s = await state(A, t)
    expect(s.covered).toEqual(['N'])
    await as(A, 'table_call', t, s.v, 'P')
    await as(B, 'table_back', t)
    expect((await state(A, t)).covered).toEqual([])
  })

  it('nothing is open directly', async () => {
    for (const q of ['select * from match_tables', 'select * from boards', 'select * from board_results', 'select * from match_boards', `select br_finish(null, 3)`])
      await expect(db.transaction(async (tx) => { await tx.exec('set local role authenticated'); await tx.query(q) })).rejects.toThrow('permission denied') // prettier-ignore
    await expect(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select my_matches()') })).rejects.toThrow('permission denied') // prettier-ignore
  })
})
