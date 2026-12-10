import path from 'node:path'
import fs from 'node:fs/promises'
import type { FileContent, FileNode, ProjectInfo } from '@shared/ipc'
import { resolveInProject, toPosix } from './paths'
import { isRootCandidate, pickDefaultRoot } from './latex/root'
import type { Settings } from './settings'

/** Folders never shown in the tree nor mirrored for compilation. */
export const IGNORED_DIRS = new Set(['.git', 'node_modules', '.texide', '.vscode', '.idea', '__pycache__'])
/** Build artefacts hidden from the tree. */
const HIDDEN_EXT = new Set([
  '.aux', '.log', '.out', '.toc', '.lof', '.lot', '.fls', '.fdb_latexmk', '.synctex.gz',
  '.bbl', '.blg', '.bcf', '.run.xml', '.nav', '.snm', '.vrb', '.xdv', '.idx', '.ind', '.ilg'
])
const MAX_TREE_ENTRIES = 5000

function isHiddenFile(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower.endsWith('.synctex.gz') || lower.endsWith('.run.xml') || lower.endsWith('.synctex(busy)')) return true
  return HIDDEN_EXT.has(path.extname(lower))
}

export class Workspace {
  root: string | null = null
  /** Last computed project info (tree, root file). */
  current: ProjectInfo | null = null
  private rootPinned: string | null = null

  constructor(private settings: Settings) {}

  async open(root: string): Promise<ProjectInfo> {
    const st = await fs.stat(root)
    if (!st.isDirectory()) throw new Error(`폴더가 아닙니다: ${root}`)
    this.root = path.resolve(root)
    this.rootPinned = this.settings.get().pinnedRoots?.[this.root] ?? null
    await this.settings.update({ lastProject: this.root })
    return this.info()
  }

  async info(): Promise<ProjectInfo> {
    if (!this.root) throw new Error('열린 프로젝트가 없습니다.')
    const counter = { n: 0 }
    const tree = await this.readTree(this.root, '', counter)
    const texFiles = flatten(tree).filter((p) => p.toLowerCase().endsWith('.tex'))
    const candidates: string[] = []
    for (const rel of texFiles) {
      try {
        const src = await fs.readFile(path.join(this.root, rel), 'utf8')
        if (isRootCandidate(src)) candidates.push(rel)
      } catch {
        /* unreadable file: skip */
      }
    }
    let rootFile = this.rootPinned && texFiles.includes(this.rootPinned) ? this.rootPinned : null
    const pinned = rootFile !== null
    if (!rootFile) rootFile = pickDefaultRoot(candidates)
    this.current = {
      root: this.root,
      name: path.basename(this.root),
      tree,
      rootFile,
      rootCandidates: candidates,
      rootPinned: pinned
    }
    return this.current
  }

  async setRootFile(rel: string | null): Promise<ProjectInfo> {
    if (!this.root) throw new Error('열린 프로젝트가 없습니다.')
    if (rel) await resolveInProject(this.root, rel)
    this.rootPinned = rel
    const pinnedRoots = { ...(this.settings.get().pinnedRoots ?? {}) }
    if (rel) pinnedRoots[this.root] = rel
    else delete pinnedRoots[this.root]
    await this.settings.update({ pinnedRoots })
    return this.info()
  }

  async readFile(rel: string): Promise<FileContent> {
    const abs = await this.abs(rel)
    const bytes = await fs.readFile(abs)
    let raw: string
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      // Never show mojibake that a later save would write back over the original bytes.
      throw new Error(`UTF-8 텍스트 파일이 아니라서 열 수 없습니다: ${rel}`)
    }
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)
    const eol: 'LF' | 'CRLF' = raw.includes('\r\n') ? 'CRLF' : 'LF'
    return { path: rel, content: raw.replace(/\r\n/g, '\n'), eol }
  }

  /** Save LF content, converting to the file's original EOL style. */
  async saveFile(rel: string, contentLF: string): Promise<void> {
    const abs = await this.abs(rel)
    let eol: 'LF' | 'CRLF' = 'LF'
    try {
      const prev = await fs.readFile(abs, 'utf8')
      if (prev.includes('\r\n')) eol = 'CRLF'
    } catch {
      /* new file */
    }
    const out = eol === 'CRLF' ? contentLF.replace(/\n/g, '\r\n') : contentLF
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, out, 'utf8')
  }

  async abs(rel: string): Promise<string> {
    if (!this.root) throw new Error('열린 프로젝트가 없습니다.')
    return resolveInProject(this.root, rel)
  }

  private async readTree(absDir: string, relDir: string, counter: { n: number }): Promise<FileNode[]> {
    let entries
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true })
    } catch {
      return []
    }
    const dirs: FileNode[] = []
    const files: FileNode[] = []
    for (const e of entries) {
      if (counter.n >= MAX_TREE_ENTRIES) break
      const rel = relDir ? `${relDir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name)) continue
        counter.n++
        dirs.push({ name: e.name, path: rel, kind: 'dir', children: await this.readTree(path.join(absDir, e.name), rel, counter) })
      } else if (e.isFile()) {
        if (isHiddenFile(e.name)) continue
        counter.n++
        files.push({ name: e.name, path: toPosix(rel), kind: 'file' })
      }
    }
    const byName = (a: FileNode, b: FileNode): number => a.name.localeCompare(b.name)
    return [...dirs.sort(byName), ...files.sort(byName)]
  }
}

function flatten(nodes: FileNode[]): string[] {
  const out: string[] = []
  for (const n of nodes) {
    if (n.kind === 'file') out.push(n.path)
    else if (n.children) out.push(...flatten(n.children))
  }
  return out
}
