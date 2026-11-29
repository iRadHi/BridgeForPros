import JSZip from 'jszip'

export interface ExtractedImage {
  name: string // e.g. image1.png
  data: Uint8Array
  mime: string
}

export interface ExtractedQuestion {
  label: string // question number/text found before the image(s), '' if none
  images: ExtractedImage[]
}

const mimeOf = (name: string) => {
  const ext = name.split('.').pop()!.toLowerCase()
  return ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/**
 * Walk the Word document in reading order.
 * - A paragraph with short text (e.g. "3") starts a new question with that label.
 * - Images attach to the current labelled question (so a footnote image stays with its problem).
 * - Images before any label become one question each; the coach fixes those in the review screen.
 */
export async function extractQuestions(file: ArrayBuffer | Uint8Array): Promise<ExtractedQuestion[]> {
  const zip = await JSZip.loadAsync(file)
  const docXml = await zip.file('word/document.xml')!.async('string')
  const relsXml = await zip.file('word/_rels/document.xml.rels')!.async('string')

  const rels = new Map<string, string>()
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1]
    const target = /Target="([^"]+)"/.exec(m[0])?.[1]
    if (id && target?.startsWith('media/')) rels.set(id, target)
  }

  const questions: ExtractedQuestion[] = []
  let current: ExtractedQuestion | null = null

  for (const [para] of docXml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const text = decode([...para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).trim()
    const embeds = [...para.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1])

    if (text && text.length <= 10 && embeds.length === 0) {
      current = { label: text, images: [] }
      questions.push(current)
      continue
    }

    for (const id of embeds) {
      const target = rels.get(id)
      const entry = target && zip.file('word/' + target)
      if (!entry) continue
      const name = target!.split('/').pop()!
      const image = { name, data: await entry.async('uint8array'), mime: mimeOf(name) }
      if (current) current.images.push(image)
      else questions.push({ label: '', images: [image] })
    }
  }

  return questions.filter((q) => q.images.length > 0)
}
