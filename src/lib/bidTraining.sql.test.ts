// @vitest-environment node
/** supabase/032_bidding_training.sql on a local Postgres (PGlite) with the app's real schema and row policies. */
import { readFileSync } from 'node:fs'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { beforeAll, expect, it } from 'vitest'

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`
const [A, B, COACH, OTHER, HW, TASK, Q1, Q2] = [1, 2, 3, 4, 5, 6, 7, 8].map(id)
const db = new PGlite()
const sql = (f: string) => readFileSync(new URL(`../../supabase/${f}`, import.meta.url), 'utf8')
const as = <T>(user: string, f: (t: Transaction) => Promise<T>) =>
  db.transaction(async (t) => {
    await t.query(`select set_config('test.uid', $1, true)`, [user])
    await t.exec('set local role authenticated')
    return f(t)
  })
const q = (user: string, text: string, args: unknown[] = []) => as(user, async (t) => (await t.query<Record<string, unknown>>(text, args)).rows)
const answer = (user: string, question: string, call: string) => q(user, 'select answer_bidding($1, $2) m', [question, call]).then((r) => r[0].m)

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions; create schema storage;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function extensions.crypt(text, text) returns text language sql as $$ select $1 $$;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, encrypted_password text);
    create table auth.sessions (user_id uuid, created_at timestamptz, ip inet, user_agent text);
    create table storage.buckets (id text primary key, name text, public boolean); create table storage.objects (bucket_id text)`)
  await db.exec(sql('schema.sql'))
  await db.exec(sql('021_question_board.sql'))
  await db.exec(sql('023_solution_board.sql'))
  await db.exec(sql('032_bidding_training.sql'))
  await db.exec(sql('032_bidding_training.sql')) // can be run again
  for (const [u, name] of [[A, 'anat'], [B, 'boaz'], [COACH, 'coach'], [OTHER, 'other']]) await db.query('insert into auth.users values ($1, $2, null, null)', [u, name + '@x']) // prettier-ignore
  await db.exec(`update profiles set role = 'coach' where id = '${COACH}'; update profiles set coach_id = '${COACH}' where id in ('${A}', '${B}')`)
  // The coach builds the homework with their own rights.
  await q(COACH, 'insert into homeworks (id, coach_id, title, published) values ($1, $2, $3, true)', [HW, COACH, 'hw'])
  await q(COACH, 'insert into homework_players values ($1, $2), ($1, $3)', [HW, A, B])
  await q(COACH, `insert into tasks (id, homework_id, kind, title, reveal_per_question) values ($1, $2, 'bidding', 't', false)`, [TASK, HW])
  await q(COACH, `insert into questions (id, task_id, bidding) values ($1, $3, '{}'), ($2, $3, '{}')`, [Q1, Q2, TASK])
  const marks = JSON.stringify({ marks: [{ call: '4C', marks: 10 }, { call: '4N', marks: 7 }] })
  await q(COACH, 'insert into question_solutions (question_id, bidding) values ($1, $3), ($2, $3)', [Q1, Q2, marks])
})

it('marks the call, keeps it final, and hides everything until then', async () => {
  expect(await q(A, 'select * from question_solutions')).toEqual([])
  await expect(q(A, 'select * from bidding_ranking($1)', [TASK])).rejects.toThrow('אחרי שעונים')
  await expect(q(A, 'insert into answers (question_id, player_id, answer, marks) values ($1, $2, $3, 10)', [Q1, A, '4C'])).rejects.toThrow()
  await expect(q(A, 'select reveal_question_solution($1)', [Q1])).rejects.toThrow()
  await expect(answer(OTHER, Q1, '4C')).rejects.toThrow('אין גישה')
  await expect(answer(A, Q1, '9C')).rejects.toThrow('לא תקינה')

  // An answer row put there directly doesn't count, and can't be given marks.
  await q(A, 'insert into answers (question_id, player_id, answer) values ($1, $2, $3)', [Q1, A, 'x'])
  await q(A, 'update answers set marks = 10 where question_id = $1', [Q1])
  expect(await q(A, 'select marks from answers')).toEqual([{ marks: null }])

  expect(await answer(A, Q1, '4N')).toBe(7)
  await expect(answer(A, Q1, '4C')).rejects.toThrow('כבר ענית')
  await q(A, `update answers set marks = 10, answer = '4C'`)
  expect(await q(A, 'select answer, marks from answers')).toEqual([{ answer: '4N', marks: 7 }])
  expect(await q(A, 'select question_id from question_solutions')).toEqual([{ question_id: Q1 }])
  expect(await q(A, 'select * from task_completions')).toEqual([])
})

it('ranks the players once the player has finished', async () => {
  expect(await answer(A, Q2, '7N')).toBe(0)
  expect(await q(A, 'select done from task_completions')).toEqual([{ done: true }])
  await answer(B, Q1, '4C')
  const table = [{ player_id: B, name: 'boaz', answered: 1, points: 10 }, { player_id: A, name: 'anat', answered: 2, points: 7 }]
  expect(await q(A, 'select * from bidding_ranking($1)', [TASK])).toEqual(table)
  expect(await q(COACH, 'select * from bidding_ranking($1)', [TASK])).toEqual(table)
  await expect(q(B, 'select * from bidding_ranking($1)', [TASK])).rejects.toThrow()
  await expect(q(OTHER, 'select * from bidding_ranking($1)', [TASK])).rejects.toThrow()
})
