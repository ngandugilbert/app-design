import { Attachment, uid } from '../state/store'

const TEXT_EXT = new Set(['md', 'markdown', 'txt', 'json', 'csv', 'tsv', 'ui', 'yaml', 'yml', 'xml', 'html', 'css', 'svg', 'js', 'ts', 'tsx', 'jsx'])
const MAX_FILE = 25 << 20
const MAX_INLINE_TEXT = 200 << 10

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`)

const readAs = (f: Blob, how: 'dataURL' | 'text') =>
  new Promise<string>((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => fail(r.error)
    how === 'dataURL' ? r.readAsDataURL(f) : r.readAsText(f)
  })

/** Reads files into attachments. Returns [attachments, errors]. */
export async function readFiles(files: File[]): Promise<[Attachment[], string[]]> {
  const out: Attachment[] = []
  const errors: string[] = []
  for (const f of files) {
    if (f.size > MAX_FILE) {
      errors.push(`${f.name} is larger than 25 MB`)
      continue
    }
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    const isImage = f.type.startsWith('image/') && ext !== 'svg'
    const isText = !isImage && (f.type.startsWith('text/') || TEXT_EXT.has(ext)) && f.size <= MAX_INLINE_TEXT
    try {
      const data = await readAs(f, 'dataURL')
      const name = f.name || (isImage ? `pasted-${Date.now()}.png` : 'file')
      const att: Attachment = {
        id: uid('a'),
        label: name,
        file: { name, mime: f.type, size: f.size, kind: isImage ? 'image' : isText ? 'text' : 'doc', data },
      }
      if (isImage) att.src = data
      if (isText) att.file!.text = await readAs(f, 'text')
      out.push(att)
    } catch {
      errors.push(`Couldn't read ${f.name}`)
    }
  }
  return [out, errors]
}

/** Files from a paste or drop event. */
export function filesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return []
  const files = [...dt.files]
  if (files.length) return files
  return [...dt.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f)
}

/** Number label shown on tiles and used in prompts: Image 2 / File 3. */
export const attachmentTag = (a: Attachment, i: number) => `${a.file && a.file.kind !== 'image' ? 'File' : 'Image'} ${i + 1}`
