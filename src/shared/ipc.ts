// Types shared by main, preload and renderer.

export interface FileNode {
  name: string
  /** Project-relative path with forward slashes, e.g. "chapters/ch1.tex". */
  path: string
  kind: 'file' | 'dir'
  children?: FileNode[]
}

export interface ProjectInfo {
  /** Absolute path of the project folder. */
  root: string
  name: string
  tree: FileNode[]
  /** Root .tex file (project-relative) chosen for compilation, if any. */
  rootFile: string | null
  /** Candidate root files (files containing \documentclass). */
  rootCandidates: string[]
  /** True when rootFile was pinned by the user rather than detected. */
  rootPinned: boolean
}

export interface FileContent {
  path: string
  content: string
  /** End-of-line style found on disk; preserved when saving. */
  eol: 'LF' | 'CRLF'
}

/** Renderer -> main buffer sync message (the BufferMirror). */
export interface BufferUpdate {
  path: string
  revision: number
  /** Full buffer text with LF line endings. */
  content: string
  dirty: boolean
}

export type Engine = 'pdflatex' | 'xelatex' | 'lualatex'
export type EngineSetting = 'auto' | Engine
export type CompileKind = 'fast' | 'full'

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info'
  /** Project-relative path, or null when the message comes from a system file / unknown. */
  file: string | null
  /** 1-based line, or null when unknown. */
  line: number | null
  message: string
  /** Extra lines from the log (context such as "l.12 \foo"). */
  detail?: string
}

export interface CompileStatus {
  state: 'idle' | 'running'
  kind?: CompileKind
  engine?: Engine
}

export interface CompileResult {
  ok: boolean
  kind: CompileKind
  engine: Engine
  projectRoot: string
  rootFile: string
  durationMs: number
  /** New PDF bytes, or null when no new PDF was produced. */
  pdf: Uint8Array | null
  diagnostics: Diagnostic[]
  /** Last lines of the log or the failure reason, for the log view. */
  logTail: string
  /** Increasing id; renderer ignores results older than the last one shown. */
  seq: number
}

export interface CompileSettings {
  engine: EngineSetting
  autoCompile: boolean
}

/** API exposed on window.texide by the preload script. */
export interface TexIdeApi {
  openProjectDialog(): Promise<ProjectInfo | null>
  getProject(): Promise<ProjectInfo | null>
  refreshTree(): Promise<ProjectInfo | null>
  readFile(path: string): Promise<FileContent>
  saveFile(path: string, content: string): Promise<void>
  updateBuffer(update: BufferUpdate): void
  closeBuffer(path: string): void
  setRootFile(path: string | null): Promise<ProjectInfo | null>
  onProjectChanged(listener: (project: ProjectInfo | null) => void): () => void
  compile(kind: CompileKind): void
  getCompileSettings(): Promise<CompileSettings>
  getLastCompileResult(): Promise<CompileResult | null>
  setCompileSettings(patch: Partial<CompileSettings>): Promise<CompileSettings>
  onCompileStatus(listener: (s: CompileStatus) => void): () => void
  onCompileResult(listener: (r: CompileResult) => void): () => void
}
