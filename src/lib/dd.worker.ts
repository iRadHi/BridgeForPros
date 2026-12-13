/// <reference lib="webworker" />
/**
 * Double-dummy solver (DDS, compiled to WebAssembly by @bridge-tools/dd) in a worker, so a solve
 * never blocks the screen. One request = one position: the tricks each card of the player to move
 * would take with perfect play by all four hands.
 */
import createModule from '@bridge-tools/dd/wasm/compiled.js'
import wasmUrl from '@bridge-tools/dd/wasm/compiled.wasm?url'
import type { DdRequest, DdResponse } from './dd'

interface DdsModule {
  _dds_init: () => void
  _dds_solve_board: (...args: number[]) => number
  _malloc: (bytes: number) => number
  _free: (ptr: number) => void
  allocateUTF8: (s: string) => number
  getValue: (ptr: number, type: 'i32') => number
  setValue: (ptr: number, value: number, type: 'i32') => void
}

const SUIT = 'SHDC'
const RANK = '..23456789TJQKA'
const SEAT = 'NESW'
const TRUMP: Record<string, number> = { S: 0, H: 1, D: 2, C: 3, N: 4 }

let mod: Promise<DdsModule> | null = null
const load = () =>
  (mod ??= (createModule as unknown as (o: object) => Promise<DdsModule>)({ locateFile: () => wasmUrl }).then((m) => {
    m._dds_init()
    return m
  }))

function solve(m: DdsModule, r: DdRequest): Record<string, number> {
  const pbn = 'N:' + [...SEAT].map((s) => r.hands[s as keyof DdRequest['hands']].join('.')).join(' ')
  const trick = [0, 1, 2].map((i) => r.trick[i])
  const deal = m.allocateUTF8(pbn)
  const out = m._malloc(13 * 3 * 4)
  for (let i = 0; i < 13; i++) m.setValue(out + i * 12, -1, 'i32')
  try {
    m._dds_solve_board(
      TRUMP[r.trump],
      SEAT.indexOf(r.leader),
      ...trick.flatMap((c) => (c ? [SUIT.indexOf(c[0]), RANK.indexOf(c[1])] : [0, 0])),
      deal,
      out,
    )
    const res: Record<string, number> = {}
    for (let i = 0; i < 13; i++) {
      const rank = m.getValue(out + i * 12, 'i32')
      if (rank <= 0) break
      const suit = m.getValue(out + i * 12 + 4, 'i32')
      res[SUIT[suit] + RANK[rank]] = m.getValue(out + i * 12 + 8, 'i32')
    }
    return res
  } finally {
    m._free(out)
    m._free(deal)
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; req: DdRequest }>) => {
  const { id, req } = e.data
  let msg: DdResponse
  try {
    msg = { id, tricks: solve(await load(), req) }
  } catch (err) {
    msg = { id, error: String(err) }
  }
  self.postMessage(msg)
}
