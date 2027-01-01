// @vitest-environment node
/** supabase/033_dd_progress.sql on a local Postgres (PGlite): own rows only. */
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, it } from 'vitest'
import { NEW, joinOld } from './ddProgress'

const [A, B] = [1, 2].map((n) => `00000000-0000-0000-0000-00000000000${n}`)
const db = new PGlite()
const sql = readFileSync(new URL('../../supabase/033_dd_progress.sql', import.meta.url), 'utf8')
const q = (user: string, text: string, role = 'authenticated') =>
  db.transaction(async (t) => {
    await t.query(`select set_config('test.uid', $1, true)`, [user])
    await t.exec(`set local role ${role}`)
    return (await t.query(text)).rows
  })

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; grant usage on schema auth to authenticated, anon;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table profiles (id uuid primary key); insert into profiles values ('${A}'), ('${B}')`)
  await db.exec(sql)
  await db.exec(sql) // can be run again
})

it('keeps one row per person and puzzle, seen and changed only by its owner', async () => {
  await q(A, `insert into dd_progress (puzzle_id, tries, seconds) values ('739', 1, 40)`)
  await q(A, `insert into dd_progress (puzzle_id, rating) values ('739', 2) on conflict (user_id, puzzle_id) do update set rating = excluded.rating`)
  expect(await q(A, 'select puzzle_id, tries, seconds, rating from dd_progress')).toEqual([{ puzzle_id: '739', tries: 1, seconds: 40, rating: 2 }])
  expect(await q(B, 'select * from dd_progress')).toEqual([])
  await q(B, 'update dd_progress set tries = 99')
  expect(await q(A, 'select tries from dd_progress')).toEqual([{ tries: 1 }])
  await expect(q(B, `insert into dd_progress (user_id, puzzle_id) values ('${A}', 'x')`)).rejects.toThrow(/row-level security/)
  await expect(q(A, 'select * from dd_progress', 'anon')).rejects.toThrow(/permission denied/)
  await expect(q(A, `insert into dd_progress (puzzle_id, rating) values ('1', 9)`)).rejects.toThrow()
})

it('joins what the browser kept with the server row', () => {
  expect(joinOld({ tries: 2, time: 30, rating: 1, note: 'n' })).toEqual({ tries: 2, seconds: 30, helped: false, rating: 1, note: 'n' })
  expect(joinOld({ tries: 1, time: 30, helped: true }, { ...NEW, tries: 3, seconds: 12, rating: 0 })).toEqual({ tries: 4, seconds: 12, helped: true, rating: 0, note: null })
})
