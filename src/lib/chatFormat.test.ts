import { describe, expect, it } from 'vitest'
import { parseRich, plainText } from './chatFormat'

describe('chat formatting', () => {
  it('bold, italic, strike', () => {
    expect(parseRich('*שלום* _עולם_ ~לא~')).toEqual([
      { t: 'b', c: ['שלום'] },
      ' ',
      { t: 'i', c: ['עולם'] },
      ' ',
      { t: 's', c: ['לא'] },
    ])
  })
  it('nested marks', () => {
    expect(parseRich('*מודגש _ונטוי_*')).toEqual([{ t: 'b', c: ['מודגש ', { t: 'i', c: ['ונטוי'] }] }])
  })
  it('leaves marks inside words and with inner spaces alone', () => {
    expect(parseRich('2*3*4')).toEqual(['2*3*4'])
    expect(parseRich('a * b * c')).toEqual(['a * b * c'])
    expect(parseRich('snake_case_name')).toEqual(['snake_case_name'])
  })
  it('code, mono block, links', () => {
    expect(parseRich('`1NT` ```\nP 2C\n```')).toEqual([{ t: 'code', text: '1NT' }, ' ', { t: 'mono', text: 'P 2C' }])
    expect(parseRich('ראו https://example.com/x.')).toEqual(['ראו ', { t: 'link', href: 'https://example.com/x' }, '.'])
  })
  it('plain text drops the marks', () => {
    expect(plainText('*4♠* _בוצע_')).toBe('4♠ בוצע')
  })
})
