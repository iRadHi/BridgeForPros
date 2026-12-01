import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extractQuestions } from './docx'

// Sample sets live outside the repo (not committed); tests skip when they're absent.
const dir = new URL('../../../Practice/', import.meta.url)
const load = (name: string) => readFileSync(new URL(name, dir))
const summary = async (name: string) =>
  (await extractQuestions(load(name))).map((q) => [q.label, q.images.map((i) => i.name)])

describe.skipIf(!existsSync(dir))('extractQuestions', () => {
  it('set1: 8 questions, footnote image stays with question 1', async () => {
    const s = await summary('set1.docx')
    expect(s).toHaveLength(8)
    expect(s[0]).toEqual(['1', ['image1.png', 'image2.png']])
    expect(s[7]).toEqual(['8', ['image9.png']])
  })

  it('set2: 8 questions, one image each', async () => {
    const s = await summary('set2.docx')
    expect(s.map((q) => q[0])).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
    expect(s.every((q) => q[1].length === 1)).toBe(true)
  })

  it('Set3: unlabelled leading images become separate questions', async () => {
    const s = await summary('Set3.docx')
    expect(s.map((q) => q[0])).toEqual(['', '', '5', '6', '7', '8'])
  })

  it('answer files: numbered 1-8, extra solution images stay with their number', async () => {
    const counts = async (name: string) => (await summary(name)).map((q) => [q[0], q[1].length])
    expect(await counts('set1 answers.docx')).toEqual([
      ['1', 1],
      ['2', 1],
      ['3', 1],
      ['4', 1],
      ['5', 1],
      ['6', 2],
      ['7', 1],
      ['8', 2],
    ])
    expect(await counts('set2 answers.docx')).toEqual([
      ['1', 1],
      ['2', 1],
      ['3', 2],
      ['4', 1],
      ['5', 1],
      ['6', 1],
      ['7', 1],
      ['8', 1],
    ])
    expect(await counts('set35 answers.docx')).toEqual([
      ['1', 2],
      ['2', 1],
      ['3', 1],
      ['4', 1],
      ['5', 1],
      ['6', 2],
      ['7', 2],
      ['8', 2],
    ])
  })
})
