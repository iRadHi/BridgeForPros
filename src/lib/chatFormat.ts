// WhatsApp-style formatting for chat messages: *bold*, _italic_, ~strike~, `code`, ```mono block```,
// plus clickable links. Returns a small tree; the chat renders it as React elements (never as HTML).

export type RichNode =
  | string
  | { t: 'b' | 'i' | 's'; c: RichNode[] }
  | { t: 'code' | 'mono'; text: string }
  | { t: 'link'; href: string }

const MARK = { '*': 'b', _: 'i', '~': 's' } as const

// ```block``` | `code` | *x* _x_ ~x~ (not inside a word, no space just inside the marks) | link
const RE =
  /```([\s\S]+?)```|`([^`\n]+)`|(?<![\p{L}\p{N}*_~])([*_~])(?!\s)([^\n]*?[^\s])\3(?![\p{L}\p{N}])|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"])/gu

export function parseRich(text: string): RichNode[] {
  const out: RichNode[] = []
  let last = 0
  for (const m of text.matchAll(RE)) {
    const i = m.index!
    if (i > last) out.push(text.slice(last, i))
    if (m[1] !== undefined) out.push({ t: 'mono', text: m[1].replace(/^\n|\n$/g, '') })
    else if (m[2] !== undefined) out.push({ t: 'code', text: m[2] })
    else if (m[3]) out.push({ t: MARK[m[3] as keyof typeof MARK], c: parseRich(m[4]) })
    else out.push({ t: 'link', href: m[5] })
    last = i + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Plain text without the marks – for previews and quotes. */
export const plainText = (text: string): string => flat(parseRich(text))

const flat = (nodes: RichNode[]): string =>
  nodes.map((n) => (typeof n === 'string' ? n : 'c' in n ? flat(n.c) : 'text' in n ? n.text : n.href)).join('')
