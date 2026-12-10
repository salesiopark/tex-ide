// LaTeX .log parser (pure; unit-tested against real MiKTeX logs).
// Expects logs produced with -file-line-error and --max-print-line=10000
// (DESIGN.md §8: MiKTeX ignores the max_print_line env var; the flag works).
import type { Diagnostic } from '@shared/ipc'

export interface ParseOptions {
  /** Map a path as written in the log to a project-relative path, or null for system files. */
  mapPath?: (raw: string) => string | null
}

const FILE_OPEN = /^\(([^()\n]*?\.[A-Za-z][A-Za-z0-9]{0,7})(?=[\s()]|$)/
const FILE_LINE_ERROR = /^(.*?\.[A-Za-z][A-Za-z0-9]{0,7}):(\d+): (.*)$/
const WARNING = /^((?:LaTeX|Package [^\s]+|Class [^\s]+|pdfTeX)(?: [^\s]+)? [Ww]arning)(?: \(([^)]*)\))?: (.*)$/
const BADBOX = /^(Over|Under)full \\[hv]box .*?(?:at lines? (\d+)(?:--\d+)?|detected at line (\d+)|in alignment at lines (\d+))/
const INPUT_LINE = /on input line (\d+)/

export function parseLatexLog(log: string, opts: ParseOptions = {}): Diagnostic[] {
  const mapPath = opts.mapPath ?? ((p: string) => p)
  const lines = log.replace(/\r\n/g, '\n').split('\n')
  const stack: string[] = []
  const out: Diagnostic[] = []
  const seen = new Set<string>()

  const currentFile = (): string | null => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const mapped = mapPath(stack[i])
      if (mapped) return mapped
    }
    return null
  }
  const push = (d: Diagnostic): void => {
    const key = `${d.severity}|${d.file}|${d.line}|${d.message}`
    if (seen.has(key)) return
    seen.add(key)
    out.push(d)
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    // --- messages that start at the beginning of a line ---
    const fle = FILE_LINE_ERROR.exec(line)
    if (fle && !line.startsWith('(')) {
      const detail = collectDetail(lines, i + 1)
      push({ severity: 'error', file: mapPath(fle[1]), line: Number(fle[2]), message: fle[3].trim(), detail })
      continue
    }
    if (line.startsWith('! ')) {
      const detail = collectDetail(lines, i + 1)
      push({ severity: 'error', file: currentFile(), line: findContextLine(lines, i + 1), message: line.slice(2).trim(), detail })
      continue
    }
    const w = WARNING.exec(line)
    if (w) {
      // Continuation lines are indented with "(pkgname)" or spaces.
      let message = w[3]
      let j = i + 1
      while (j < lines.length && lines[j].trim() !== '' && /^(\([^)]*\)\s+|\s{4,})/.test(lines[j])) {
        message += ' ' + lines[j].replace(/^\([^)]*\)\s+/, '').trim()
        j++
      }
      const m = INPUT_LINE.exec(message)
      const label = w[1].startsWith('LaTeX') ? '' : `${w[1].replace(/ [Ww]arning$/, '')}: `
      push({ severity: 'warning', file: currentFile(), line: m ? Number(m[1]) : null, message: label + message.trim() })
      // fall through to the paren scan below for the current line only
    } else {
      const b = BADBOX.exec(line)
      if (b) {
        const ln = Number(b[2] ?? b[3] ?? b[4])
        push({ severity: b[1] === 'Over' ? 'warning' : 'info', file: currentFile(), line: Number.isFinite(ln) ? ln : null, message: line.trim() })
      }
    }

    // --- track the file stack: "(path" opens, ")" closes ---
    scanParens(line, stack)
  }
  return out
}

function scanParens(line: string, stack: string[]): void {
  for (let k = 0; k < line.length; k++) {
    const ch = line[k]
    if (ch === '(') {
      const m = FILE_OPEN.exec(line.slice(k))
      if (m) {
        stack.push(m[1].replace(/^"|"$/g, ''))
        k += m[0].length - 1
      } else {
        stack.push('') // non-file paren: keep balance
      }
    } else if (ch === ')') {
      stack.pop()
    }
  }
}

/** The "l.<n>" context line that TeX prints after an error (may follow help text). */
function findContextLine(lines: string[], start: number): number | null {
  for (let j = start; j < Math.min(lines.length, start + 15); j++) {
    const m = /^l\.(\d+)/.exec(lines[j])
    if (m) return Number(m[1])
    if (j > start && (lines[j].startsWith('! ') || FILE_LINE_ERROR.test(lines[j]))) {
      // The next error carries its own context; borrow its line only if it is a file-line error.
      const f = FILE_LINE_ERROR.exec(lines[j])
      return f ? Number(f[2]) : null
    }
  }
  return null
}

/** Lines following an error up to the first blank line (max 4), e.g. "l.3 \foo". */
function collectDetail(lines: string[], start: number): string | undefined {
  const parts: string[] = []
  for (let j = start; j < lines.length && parts.length < 4; j++) {
    if (lines[j].trim() === '') break
    parts.push(lines[j])
  }
  return parts.length ? parts.join('\n') : undefined
}
