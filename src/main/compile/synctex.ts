// SyncTeX via the `synctex` CLI (DESIGN.md §3.7). Paths given to the CLI must be
// absolute mirror paths; results are in PDF points with a top-left origin.
import { execFile } from 'node:child_process'

export interface SyncBox {
  page: number
  /** Box left / top / width / height in PDF points (origin top-left). */
  x: number
  y: number
  w: number
  h: number
}

export interface SyncSource {
  /** Absolute input path as recorded by SyncTeX. */
  input: string
  line: number
  column: number
}

function run(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('synctex', args, { cwd, windowsHide: true, timeout: 10_000 }, (err, stdout) => {
      if (err && !stdout) reject(err)
      else resolve(String(stdout))
    })
  })
}

/** Parse "Key:value" records between "SyncTeX result begin/end". */
export function parseRecords(out: string): Record<string, string>[] {
  const records: Record<string, string>[] = []
  let cur: Record<string, string> | null = null
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === 'SyncTeX result begin') continue
    if (line === 'SyncTeX result end') break
    const m = /^(\w+):(.*)$/.exec(line)
    if (!m) continue
    const [, key, value] = m
    // "Output:" (view) or "Output:" (edit) starts a record; a repeated key also starts one.
    if (!cur || key === 'Output' || (key === 'Page' && 'Page' in cur) || (key === 'Input' && 'Input' in cur)) {
      cur = {}
      records.push(cur)
    }
    cur[key] = value
  }
  return records
}

/** Source line -> PDF boxes. */
export async function forwardSearch(cwd: string, pdfName: string, absInput: string, line: number, column: number): Promise<SyncBox[]> {
  const out = await run(['view', '-i', `${line}:${Math.max(0, column)}:${absInput}`, '-o', pdfName], cwd)
  return parseRecords(out)
    .filter((r) => r.Page && r.h && r.v)
    .map((r) => {
      const h = Number(r.H) || 10
      return { page: Number(r.Page), x: Number(r.h), y: Number(r.v) - h, w: Number(r.W) || 0, h }
    })
    .filter((b) => Number.isFinite(b.page) && Number.isFinite(b.x) && Number.isFinite(b.y))
}

/** PDF point -> source location. */
export async function inverseSearch(cwd: string, pdfName: string, page: number, x: number, y: number): Promise<SyncSource | null> {
  const out = await run(['edit', '-o', `${page}:${x.toFixed(2)}:${y.toFixed(2)}:${pdfName}`], cwd)
  const r = parseRecords(out).find((rec) => rec.Input && rec.Line)
  if (!r) return null
  const line = Number(r.Line)
  if (!Number.isFinite(line) || line < 1) return null
  return { input: r.Input, line, column: Math.max(0, Number(r.Column) || 0) }
}
