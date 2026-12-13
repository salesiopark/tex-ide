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
  /** How rootFile was chosen. */
  rootSource: RootSource
}

export type RootSource = 'pinned' | 'magic' | 'auto'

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

/** A SyncTeX box on a PDF page, in PDF points with a top-left origin. */
export interface SyncBox {
  page: number
  x: number
  y: number
  w: number
  h: number
}

export interface SyncTarget {
  file: string
  line: number
}

export interface FsChange {
  kind: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir'
  path: string
}

export type MenuCommand = 'openFolder' | 'save' | 'saveAll' | 'compile' | 'print' | 'toggleInvert'

/** Page size for printing (first page of the PDF), in PDF points. */
export interface PrintRequest {
  widthPt: number
  heightPt: number
}

export interface PrintResult {
  success: boolean
  /** e.g. 'cancelled' or 'failed' */
  reason?: string
}

/** API exposed on window.texide by the preload script. */
/** One chapter/section heading of the document (DocOutline). */
export interface SectionEntry {
  /** -1 part, 0 chapter, 1 section, 2 subsection, 3 subsubsection, 4 paragraph, 5 subparagraph */
  level: number
  title: string
  /** Number as LaTeX would print it with the standard classes; null when unnumbered. */
  number: string | null
  file: string
  line: number
}

export type LabelKind = 'equation' | 'theorem' | 'figure' | 'table' | 'section' | 'other'

export interface LabelEntry {
  key: string
  file: string
  line: number
  kind: LabelKind
  /** 수식, 그림, 표, 절, 기타 or the theorem's display name (\newtheorem{thm}{정리} → 정리) */
  kindName: string
  preview: string
  /** From the last compile's .aux; null before the first compile or for a new label. */
  number: string | null
  page: string | null
}

export interface DocOutline {
  root: string | null
  /** Files reached from the root through \input / \include. */
  files: string[]
  sections: SectionEntry[]
  labels: LabelEntry[]
}

/** Snapshot of PDF scroll/zoom state preserved across dock/undock transitions. */
export interface PdfViewState {
  /** 0-based page index. */
  page: number
  /** Scroll fraction within the page (>= 0). */
  frac: number
  /** 'fit' for fit-width, or an explicit numeric scale. */
  zoom: 'fit' | number
}

export interface PdfWindowState {
  docked: boolean
  /** Persisted invert preference, or null if not yet saved in main settings. */
  inverted: boolean | null
  viewState: PdfViewState | null
}

export interface PdfDockChange {
  docked: boolean
  viewState: PdfViewState | null
}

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
  getCompileStatus(): Promise<CompileStatus>
  getLastCompileResult(): Promise<CompileResult | null>
  setCompileSettings(patch: Partial<CompileSettings>): Promise<CompileSettings>
  onCompileStatus(listener: (s: CompileStatus) => void): () => void
  onCompileResult(listener: (r: CompileResult) => void): () => void
  setActiveFile(path: string): void
  syncForward(path: string, line: number, column: number): Promise<SyncBox[]>
  syncInverse(page: number, x: number, y: number): Promise<SyncTarget | null>
  onFilesChanged(listener: (changes: FsChange[]) => void): () => void
  print(req: PrintRequest): Promise<PrintResult>
  onMenuCommand(listener: (cmd: MenuCommand) => void): () => void
  getOutline(): Promise<DocOutline>
  /** Sources or numbers may have changed (edits, saves, compiles, root change). */
  onOutlineDirty(listener: () => void): () => void
  // PDF dock / undock and cross-window sync
  getPdfState(): Promise<PdfWindowState>
  undockPdf(viewState?: PdfViewState | null): Promise<void>
  dockPdf(viewState?: PdfViewState | null): Promise<void>
  focusPdfWindow(): Promise<void>
  reportPdfViewState(viewState: PdfViewState): void
  setPdfInverted(inverted: boolean): void
  onPdfDockChanged(listener: (change: PdfDockChange) => void): () => void
  onPdfInvertedChanged(listener: (inverted: boolean) => void): () => void
  highlightPdf(boxes: SyncBox[]): void
  onPdfHighlight(listener: (boxes: SyncBox[]) => void): () => void
  requestForwardSync(): void
  onForwardSyncRequest(listener: () => void): () => void
  revealSource(file: string, line: number): void
  onRevealSource(listener: (target: SyncTarget) => void): () => void
  reportStatus(message: string): void
  onStatusMessage(listener: (message: string) => void): () => void
}
