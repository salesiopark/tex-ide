// Single serial compile queue shared by fast / full / (later) AI compiles (DESIGN.md §8).
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { CompileKind, CompileResult, CompileStatus, Diagnostic, Engine, EngineSetting } from '@shared/ipc'
import { ProjectMirror, type MirrorBuffer } from './mirror'
import { fastCommand, fullCommand, resolveEngine } from './engine'
import { parseLatexLog } from '../latex/logParser'
import { isInside, toPosix } from '../paths'

const FAST_TIMEOUT_MS = 60_000
const FULL_TIMEOUT_MS = 300_000

export interface CompileContext {
  projectRoot: string
  rootFile: string
  engineSetting: EngineSetting
  buffers: MirrorBuffer[]
}

export interface CompileServiceEvents {
  status(s: CompileStatus): void
  result(r: CompileResult): void
}

export interface BuildInfo {
  mirrorDir: string
  /** Folder of the root file inside the mirror (compiler cwd). */
  cwd: string
  pdfName: string
}

export class CompileService {
  private mirror: ProjectMirror | null = null
  private running = false
  private pending: CompileKind | null = null
  private seq = 0
  private child: ReturnType<typeof spawn> | null = null
  /** Last result and last produced PDF, replayed to a renderer that (re)loads. */
  private lastResult: CompileResult | null = null
  private lastPdf: Uint8Array | null = null
  /** Where the PDF shown to the user was built (for SyncTeX). */
  private build: BuildInfo | null = null
  /** True after one automatic .aux cleanup, until a compile has no .aux errors. */
  private auxRecovered = false

  constructor(
    private getContext: () => CompileContext | null,
    private events: CompileServiceEvents
  ) {}

  buildInfo(): BuildInfo | null {
    return this.build
  }

  /** Mirror path of a project-relative file (for SyncTeX input paths). */
  mirrorPath(rel: string): string | null {
    return this.mirror ? this.mirror.abs(rel) : null
  }

  /** Latest result, carrying the latest PDF even if that result produced none. */
  last(): CompileResult | null {
    return this.lastResult ? { ...this.lastResult, pdf: this.lastPdf } : null
  }

  private emit(r: CompileResult): void {
    this.lastResult = r
    if (r.pdf) this.lastPdf = r.pdf
    this.events.result(r)
  }

  /** Queue a compile. While one runs, at most one more is kept; 'full' wins over 'fast'. */
  request(kind: CompileKind): void {
    if (this.running) {
      this.pending = this.pending === 'full' || kind === 'full' ? 'full' : 'fast'
      return
    }
    void this.run(kind)
  }

  /** Project changed: drop the queue and mirror. */
  reset(): void {
    this.pending = null
    this.mirror = null
    this.lastResult = null
    this.lastPdf = null
    this.build = null
    this.auxRecovered = false
    this.kill()
  }

  private async run(kind: CompileKind): Promise<void> {
    const ctx = this.getContext()
    if (!ctx) return
    this.running = true
    const started = Date.now()
    const seq = ++this.seq
    let engine: Engine = 'pdflatex'
    try {
      if (!this.mirror || this.mirror.projectRoot !== ctx.projectRoot) this.mirror = new ProjectMirror(ctx.projectRoot)
      const mirror = this.mirror

      const rootRel = ctx.rootFile
      const rootDirRel = path.posix.dirname(rootRel) === '.' ? '' : path.posix.dirname(rootRel)
      const rootName = path.posix.basename(rootRel)
      const jobName = rootName.replace(/\.tex$/i, '')
      const outRel = (ext: string): string => (rootDirRel ? `${rootDirRel}/${jobName}${ext}` : `${jobName}${ext}`)

      await mirror.sync(ctx.buffers, new Set([outRel('.pdf'), outRel('.synctex.gz')]))

      const rootBuf = ctx.buffers.find((b) => b.path === rootRel)
      const rootSource = rootBuf?.content ?? (await fs.readFile(mirror.abs(rootRel), 'utf8').catch(() => ''))
      engine = resolveEngine(ctx.engineSetting, rootSource)

      const cwd = rootDirRel ? mirror.abs(rootDirRel) : mirror.dir
      const pdfPath = path.join(cwd, `${jobName}.pdf`)
      const logPath = path.join(cwd, `${jobName}.log`)
      // First build in a fresh mirror needs a full run (references, bibliography).
      const hasAux = await fs.stat(path.join(cwd, `${jobName}.aux`)).then(() => true, () => false)
      const effectiveKind: CompileKind = kind === 'fast' && !hasAux ? 'full' : kind
      this.events.status({ state: 'running', kind: effectiveKind, engine })

      const pdfBefore = await fs.stat(pdfPath).then((s) => s.mtimeMs, () => 0)
      const { cmd, args } = effectiveKind === 'fast' ? fastCommand(engine, rootName) : fullCommand(engine, rootName)
      const proc = await this.exec(cmd, args, cwd, effectiveKind === 'fast' ? FAST_TIMEOUT_MS : FULL_TIMEOUT_MS)

      const log = await fs.readFile(logPath, 'utf8').catch(() => '')
      const mapPath = (raw: string): string | null => mapLogPath(raw, cwd, mirror.dir)
      const diagnostics: Diagnostic[] = log ? parseLatexLog(log, { mapPath }) : []
      if (proc.error) diagnostics.unshift({ severity: 'error', file: null, line: null, message: proc.error })

      const pdfAfter = await fs.stat(pdfPath).then((s) => s.mtimeMs, () => 0)
      // Send the PDF when it changed, or when this session has not sent one yet
      // (e.g. latexmk found the mirror up to date from an earlier session).
      const pdf = pdfAfter > 0 && (pdfAfter > pdfBefore || !this.lastPdf) ? new Uint8Array(await fs.readFile(pdfPath)) : null
      const errors = diagnostics.filter((d) => d.severity === 'error').length
      if (pdf) this.build = { mirrorDir: mirror.dir, cwd, pdfName: `${jobName}.pdf` }

      // A broken .aux (e.g. written by a fast pass that failed mid-document) makes every
      // later run fail. Delete the aux files once and rebuild (DESIGN.md §8, agy #3).
      // TeX reports such errors at the root's \begin{document} line (where the .aux is read)
      // or, less often, inside the .aux itself.
      const beginLine = beginDocumentLine(rootSource)
      const auxBroken = diagnostics.some(
        (d) => d.severity === 'error' && (d.file?.toLowerCase().endsWith('.aux') || (beginLine !== null && d.file === rootRel && d.line === beginLine))
      )
      if (auxBroken && !this.auxRecovered) {
        this.auxRecovered = true
        await removeAuxFiles(cwd)
        this.pending = 'full'
        diagnostics.unshift({ severity: 'info', file: null, line: null, message: '손상된 .aux 파일을 지우고 다시 컴파일합니다.' })
      } else if (!auxBroken) {
        this.auxRecovered = false
      }

      this.emit({
        ok: !proc.error && errors === 0 && proc.code === 0,
        kind: effectiveKind,
        engine,
        projectRoot: ctx.projectRoot,
        rootFile: rootRel,
        durationMs: Date.now() - started,
        pdf,
        diagnostics,
        logTail: (proc.error ? proc.error + '\n\n' : '') + tail(log || proc.output, 60),
        seq
      })
    } catch (e) {
      this.emit({
        ok: false,
        kind,
        engine,
        projectRoot: ctx.projectRoot,
        rootFile: ctx.rootFile,
        durationMs: Date.now() - started,
        pdf: null,
        diagnostics: [{ severity: 'error', file: null, line: null, message: (e as Error).message }],
        logTail: String((e as Error).stack ?? e),
        seq
      })
    } finally {
      this.running = false
      this.events.status({ state: 'idle' })
      const next = this.pending
      this.pending = null
      if (next) void this.run(next)
    }
  }

  private exec(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; output: string; error?: string }> {
    return new Promise((resolve) => {
      let output = ''
      let timedOut = false
      const child = spawn(cmd, args, { cwd, shell: false, windowsHide: true, env: process.env })
      this.child = child
      const onData = (b: Buffer): void => {
        output += b.toString('utf8')
        if (output.length > 200_000) output = output.slice(-100_000)
      }
      child.stdout?.on('data', onData)
      child.stderr?.on('data', onData)
      child.stdin?.end() // never wait for terminal input
      const timer = setTimeout(() => {
        timedOut = true
        this.kill()
      }, timeoutMs)
      child.on('error', (err) => {
        clearTimeout(timer)
        this.child = null
        const msg = (err as NodeJS.ErrnoException).code === 'ENOENT' ? `'${cmd}' 실행 파일을 찾을 수 없습니다. TeX 배포판(MiKTeX)이 PATH에 있는지 확인하세요.` : err.message
        resolve({ code: null, output, error: msg })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        this.child = null
        resolve({ code, output, error: timedOut ? `컴파일 시간 초과 (${Math.round(timeoutMs / 1000)}초)` : undefined })
      })
    })
  }

  /** Kill the running compiler and its children (child.kill() does not reach them on Windows). */
  kill(): void {
    const child = this.child
    if (!child?.pid) return
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
    else child.kill('SIGKILL')
  }
}

/** Map a path from the log (relative to cwd, or absolute) to a project-relative path; null if outside the mirror. */
export function mapLogPath(raw: string, cwd: string, mirrorDir: string): string | null {
  const cleaned = raw.trim().replace(/^"|"$/g, '')
  if (!cleaned) return null
  const abs = path.resolve(cwd, cleaned)
  if (!isInside(mirrorDir, abs)) return null
  return toPosix(path.relative(mirrorDir, abs))
}

/** 1-based line of the first \begin{document} outside a comment, or null. */
export function beginDocumentLine(source: string): number | null {
  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const code = lines[i].replace(/(^|[^\\])%.*$/, '$1')
    if (/\\begin\s*\{document\}/.test(code)) return i + 1
  }
  return null
}

async function removeAuxFiles(dir: string): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])
  for (const e of entries) {
    if (e.isFile() && e.name.toLowerCase().endsWith('.aux')) await fs.rm(path.join(e.parentPath, e.name), { force: true })
  }
}

function tail(text: string, n: number): string {
  const lines = text.split(/\r?\n/)
  return lines.slice(-n).join('\n')
}
