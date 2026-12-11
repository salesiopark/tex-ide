// Document structure (chapters/sections) and labels for the side bar (pure; unit-tested).
// Sections and labels come from the sources (following \input/\include from the root);
// the numbers LaTeX gave the labels come from the .aux files of the last compile.
import path from 'node:path'
import type { DocOutline, LabelEntry, LabelKind, SectionEntry } from '@shared/ipc'
import { stripComments } from './root'

const SECTION_LEVEL: Record<string, number> = {
  part: -1,
  chapter: 0,
  addchap: 0,
  section: 1,
  addsec: 1,
  subsection: 2,
  subsubsection: 3,
  paragraph: 4,
  subparagraph: 5
}

const MATH_ENVS = new Set(
  ['equation', 'align', 'gather', 'multline', 'flalign', 'alignat', 'eqnarray', 'dmath', 'subequations'].flatMap((e) => [e, e + '*'])
)
const FIGURE_ENVS = new Set(['figure', 'figure*', 'subfigure', 'wrapfigure'])
const TABLE_ENVS = new Set(['table', 'table*', 'subtable', 'longtable', 'wraptable'])
const VERBATIM_ENVS = ['verbatim', 'verbatim*', 'Verbatim', 'lstlisting', 'minted', 'comment']
/** Theorem-like environments usually declared in a class or package we do not read. */
const DEFAULT_THEOREMS: Record<string, string> = {
  theorem: 'Theorem',
  lemma: 'Lemma',
  proposition: 'Proposition',
  corollary: 'Corollary',
  definition: 'Definition',
  remark: 'Remark',
  example: 'Example',
  conjecture: 'Conjecture',
  claim: 'Claim',
  exercise: 'Exercise',
  problem: 'Problem'
}

type ScanEvent =
  | { type: 'section'; cmd: string; level: number; starred: boolean; title: string; line: number }
  | { type: 'label'; key: string; line: number; envs: { name: string; preview: string }[] }
  | { type: 'include'; target: string; relativeToFile: boolean; line: number }
  | { type: 'appendix'; line: number }
  | { type: 'newtheorem'; env: string; name: string }

// ---------------------------------------------------------------- text helpers

/** Reads a balanced group starting at `open` (index of `{` or `[`); returns [content, indexAfter]. */
function readGroup(s: string, open: number): [string, number] | null {
  const o = s[open]
  const c = o === '{' ? '}' : o === '[' ? ']' : null
  if (!c) return null
  let depth = 0
  for (let i = open; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') {
      i++ // skip escaped char (\{ \} \[ …)
      continue
    }
    if (ch === o) depth++
    else if (ch === c && --depth === 0) return [s.slice(open + 1, i), i + 1]
  }
  return null
}

function skipSpace(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i])) i++
  return i
}

/** Optional [..] then required {..}; returns [optional, required, indexAfter]. */
function readArgs(s: string, i: number, required: number): { opt: string | null; args: string[]; end: number } | null {
  let j = skipSpace(s, i)
  let opt: string | null = null
  if (s[j] === '[') {
    const g = readGroup(s, j)
    if (!g) return null
    opt = g[0]
    j = skipSpace(s, g[1])
  }
  const args: string[] = []
  for (let k = 0; k < required; k++) {
    if (s[j] !== '{') return null
    const g = readGroup(s, j)
    if (!g) return null
    args.push(g[0])
    j = k + 1 < required ? skipSpace(s, g[1]) : g[1]
  }
  return { opt, args, end: j }
}

/** Plain-ish one-line text for titles and previews. */
export function cleanTitle(src: string, max = 90): string {
  let t = src
    .replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:textbf|textit|emph|textrm|textsf|texttt|textsc|underline|mbox|text)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:\\|(?:newline|linebreak|nonumber|notag|item|centering)(?![A-Za-z]))\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + '…'
  return t
}

/** Blank the inside of verbatim-like environments (keeping newlines). */
function blankVerbatim(s: string): string {
  for (const env of VERBATIM_ENVS) {
    const begin = `\\begin{${env}}`
    const end = `\\end{${env}}`
    let from = 0
    for (;;) {
      const b = s.indexOf(begin, from)
      if (b < 0) break
      const start = b + begin.length
      let e = s.indexOf(end, start)
      if (e < 0) e = s.length
      s = s.slice(0, start) + s.slice(start, e).replace(/[^\n]/g, ' ') + s.slice(e)
      from = e + end.length
    }
  }
  return s
}

// ---------------------------------------------------------------- one file

function previewFor(env: string, body: string, labelAt: number): string {
  // body: environment text from after \begin{env} to its \end (or end of file)
  const caption = /\\caption\s*(?:\[[^\]]*\])?\s*\{/.exec(body)
  if ((FIGURE_ENVS.has(env) || TABLE_ENVS.has(env)) && caption) {
    const g = readGroup(body, caption.index + caption[0].length - 1)
    if (g) return cleanTitle(g[0])
  }
  if (MATH_ENVS.has(env)) {
    // the row (between \\) that holds the label
    let start = 0
    let end = body.length
    const rows = /\\\\/g
    let m: RegExpExecArray | null
    while ((m = rows.exec(body))) {
      if (m.index < labelAt) start = m.index + 2
      else {
        end = m.index
        break
      }
    }
    return cleanTitle(body.slice(start, end).replace(/&/g, ' '), 70)
  }
  const t = skipSpace(body, 0)
  if (body[t] === '[') {
    const g = readGroup(body, t)
    if (g) return cleanTitle(g[0])
  }
  return cleanTitle(body, 60)
}

export function scanTex(text: string): ScanEvent[] {
  const s = blankVerbatim(stripComments(text.replace(/\r\n?/g, '\n')))
  const lineStarts = [0]
  for (let i = 0; i < s.length; i++) if (s[i] === '\n') lineStarts.push(i + 1)
  const lineOf = (pos: number): number => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
  const events: ScanEvent[] = []
  const stack: { name: string; bodyStart: number }[] = []
  const re =
    /\\(part|chapter|addchap|section|addsec|subsection|subsubsection|paragraph|subparagraph|label|begin|end|input|include|subfile|import|subimport|inputfrom|subinputfrom|appendix|newtheorem)(?![A-Za-z@])(\*?)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    const cmd = m[1]
    const after = m.index + m[0].length
    const line = lineOf(m.index)
    if (cmd in SECTION_LEVEL) {
      const a = readArgs(s, after, 1)
      if (!a) continue
      events.push({ type: 'section', cmd, level: SECTION_LEVEL[cmd], starred: m[2] === '*' || cmd.startsWith('add'), title: cleanTitle(a.args[0]), line })
      re.lastIndex = a.end
    } else if (cmd === 'label') {
      const j = skipSpace(s, after)
      const g = s[j] === '{' ? readGroup(s, j) : null
      if (!g) continue
      const key = g[0].trim()
      const envs = [...stack].reverse().map((e) => {
        const endTag = s.indexOf(`\\end{${e.name}}`, m!.index)
        const body = s.slice(e.bodyStart, endTag < 0 ? s.length : endTag)
        return { name: e.name, preview: previewFor(e.name, body, m!.index - e.bodyStart) }
      })
      if (key) events.push({ type: 'label', key, line, envs })
    } else if (cmd === 'begin' || cmd === 'end') {
      const j = skipSpace(s, after)
      const g = s[j] === '{' ? readGroup(s, j) : null
      if (!g) continue
      const name = g[0].trim()
      if (cmd === 'begin') stack.push({ name, bodyStart: g[1] })
      else {
        const k = stack.map((e) => e.name).lastIndexOf(name)
        if (k >= 0) stack.length = k
      }
    } else if (cmd === 'input' || cmd === 'include' || cmd === 'subfile') {
      const j = skipSpace(s, after)
      let target: string | null = null
      if (s[j] === '{') target = readGroup(s, j)?.[0] ?? null
      else if (cmd === 'input') target = /^[^\s{}\\%]+/.exec(s.slice(j))?.[0] ?? null // \input file
      if (target?.trim()) events.push({ type: 'include', target: target.trim(), relativeToFile: false, line })
    } else if (cmd === 'import' || cmd === 'subimport' || cmd === 'inputfrom' || cmd === 'subinputfrom') {
      const a = readArgs(s, after, 2)
      if (!a) continue
      const dir = a.args[0].trim()
      events.push({ type: 'include', target: path.posix.join(dir, a.args[1].trim()), relativeToFile: cmd.startsWith('sub'), line })
    } else if (cmd === 'appendix') {
      events.push({ type: 'appendix', line })
    } else if (cmd === 'newtheorem') {
      // \newtheorem{env}{Name}  \newtheorem{env}[counter]{Name}  \newtheorem{env}{Name}[within]  \newtheorem*{env}{Name}
      let j = skipSpace(s, after)
      const env = s[j] === '{' ? readGroup(s, j) : null
      if (!env) continue
      j = skipSpace(s, env[1])
      if (s[j] === '[') {
        const g = readGroup(s, j)
        if (!g) continue
        j = skipSpace(s, g[1])
      }
      const name = s[j] === '{' ? readGroup(s, j) : null
      if (name) events.push({ type: 'newtheorem', env: env[0].trim(), name: cleanTitle(name[0], 40) })
    }
  }
  return events
}

// ---------------------------------------------------------------- whole document

export type ReadSource = (rel: string) => Promise<string | null>

interface Located<T> {
  file: string
  ev: T
}

/** Resolve an \input/\include target to a project-relative .tex path, like TeX does. */
function candidates(baseDir: string, target: string): string[] {
  const p = path.posix.normalize(path.posix.join(baseDir, target.replace(/\\/g, '/')))
  if (p.startsWith('../') || p === '..') return []
  return /\.tex$/i.test(p) ? [p] : [p + '.tex', p]
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX']
const alpha = (n: number): string => (n >= 1 && n <= 26 ? String.fromCharCode(64 + n) : String(n))

export async function buildOutline(rootFile: string, read: ReadSource, labelNumbers?: Map<string, AuxLabel>): Promise<DocOutline> {
  const rootDir = path.posix.dirname(rootFile) === '.' ? '' : path.posix.dirname(rootFile)
  const seq: Located<ScanEvent>[] = []
  const visiting = new Set<string>()
  const files: string[] = []

  const walk = async (rel: string, depth: number): Promise<void> => {
    if (depth > 20 || visiting.has(rel)) return
    const text = await read(rel)
    if (text === null) return
    visiting.add(rel)
    files.push(rel)
    const fileDir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)
    for (const ev of scanTex(text)) {
      if (ev.type !== 'include') {
        seq.push({ file: rel, ev })
        continue
      }
      for (const c of candidates(ev.relativeToFile ? fileDir : rootDir, ev.target)) {
        if (visiting.has(c)) break // cycle
        if ((await read(c)) !== null) {
          await walk(c, depth + 1)
          break
        }
      }
    }
    visiting.delete(rel)
  }
  await walk(rootFile, 0)

  // theorem-like environments and their display names
  const theorems = new Map(Object.entries(DEFAULT_THEOREMS))
  for (const { ev } of seq) if (ev.type === 'newtheorem') theorems.set(ev.env, ev.name)

  // section numbering (default classes: article secnumdepth 3, book/report 2)
  const hasChapter = seq.some(({ ev }) => ev.type === 'section' && ev.cmd === 'chapter')
  const secnumdepth = hasChapter ? 2 : 3
  const top = hasChapter ? 0 : 1
  const counters = new Map<number, number>()
  let appendix = false
  const sections: SectionEntry[] = []
  const labels: LabelEntry[] = []
  let lastSection: { file: string; line: number; title: string } | null = null

  for (const { file, ev } of seq) {
    if (ev.type === 'appendix') {
      appendix = true
      counters.set(top, 0)
    } else if (ev.type === 'section') {
      let number: string | null = null
      if (!ev.starred && ev.level <= secnumdepth) {
        counters.set(ev.level, (counters.get(ev.level) ?? 0) + 1)
        // \part does not reset chapters (standard classes)
        if (ev.level >= 0) for (const l of [...counters.keys()]) if (l > ev.level) counters.set(l, 0)
        if (ev.level === -1) number = ROMAN[(counters.get(-1) ?? 1) - 1] ?? String(counters.get(-1))
        else {
          const parts: string[] = []
          for (let l = top; l <= ev.level; l++) {
            const n = counters.get(l) ?? 0
            parts.push(l === top && appendix ? alpha(n) : String(n))
          }
          number = parts.join('.')
        }
      }
      sections.push({ level: ev.level, title: ev.title || '(제목 없음)', number, file, line: ev.line })
      lastSection = { file, line: ev.line, title: ev.title }
    } else if (ev.type === 'label') {
      let kind: LabelKind = 'other'
      let kindName = '기타'
      let preview = ''
      for (const e of ev.envs) {
        if (MATH_ENVS.has(e.name)) [kind, kindName] = ['equation', '수식']
        else if (theorems.has(e.name.replace(/\*$/, ''))) [kind, kindName] = ['theorem', theorems.get(e.name.replace(/\*$/, ''))!]
        else if (FIGURE_ENVS.has(e.name)) [kind, kindName] = ['figure', '그림']
        else if (TABLE_ENVS.has(e.name)) [kind, kindName] = ['table', '표']
        else continue
        preview = e.preview
        break
      }
      if (kind === 'other' && lastSection && lastSection.file === file && ev.line - lastSection.line <= 2) {
        ;[kind, kindName, preview] = ['section', '절', lastSection.title]
      } else if (kind === 'other' && ev.envs[0]) {
        preview = ev.envs[0].preview
      }
      const aux = labelNumbers?.get(ev.key)
      labels.push({ key: ev.key, file, line: ev.line, kind, kindName, preview, number: aux?.number ?? null, page: aux?.page ?? null })
    }
  }
  return { root: rootFile, files, sections, labels }
}

// ---------------------------------------------------------------- .aux

export interface AuxLabel {
  number: string
  page: string
}

/** \newlabel{key}{{number}{page}...} entries and \@input{other.aux} files of one .aux file. */
export function parseAux(text: string): { labels: Map<string, AuxLabel>; inputs: string[] } {
  const labels = new Map<string, AuxLabel>()
  const inputs: string[] = []
  const re = /\\newlabel\{|\\@input\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1
    const keyG = readGroup(text, open)
    if (!keyG) continue
    if (m[0].startsWith('\\@input')) {
      inputs.push(keyG[0].trim())
      re.lastIndex = keyG[1]
      continue
    }
    const key = keyG[0]
    const data = text[keyG[1]] === '{' ? readGroup(text, keyG[1]) : null
    if (!data) continue
    re.lastIndex = data[1]
    if (key.endsWith('@cref')) continue
    const num = data[0][0] === '{' ? readGroup(data[0], 0) : null
    const page = num && data[0][num[1]] === '{' ? readGroup(data[0], num[1]) : null
    if (!num) continue
    labels.set(key, { number: cleanAuxText(num[0]), page: page ? cleanAuxText(page[0]) : '' })
  }
  return { labels, inputs }
}

function cleanAuxText(s: string): string {
  return s
    .replace(/\\relax\s*/g, '')
    .replace(/\\(?:textup|textrm|mbox|ensuremath)\s*/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Read <job>.aux and the aux files it \@input's (written by \include). */
export async function readAuxLabels(readAbs: (abs: string) => Promise<string | null>, auxPath: string): Promise<Map<string, AuxLabel>> {
  const all = new Map<string, AuxLabel>()
  const dir = path.dirname(auxPath)
  const seen = new Set<string>()
  const visit = async (abs: string, depth: number): Promise<void> => {
    if (depth > 20 || seen.has(abs)) return
    seen.add(abs)
    const text = await readAbs(abs)
    if (text === null) return
    const { labels, inputs } = parseAux(text)
    for (const [k, v] of labels) all.set(k, v)
    for (const i of inputs) await visit(path.join(dir, i), depth + 1)
  }
  await visit(auxPath, 0)
  return all
}
