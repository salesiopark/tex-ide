// Project mirror for compiling unsaved buffers (DESIGN.md §8).
// The whole project tree is copy-synced into %TEMP%\texide\<hash>\ and the
// compiler runs in place there, so ./ paths, \include aux files, bibtex/biber
// all behave natively. Build artefacts in the mirror are never deleted.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { IGNORED_DIRS } from '../workspace'

/** Never copied from the project: they are produced in the mirror. */
const ARTEFACT_EXT = new Set([
  '.aux', '.log', '.out', '.toc', '.lof', '.lot', '.fls', '.fdb_latexmk', '.bbl', '.blg', '.bcf',
  '.nav', '.snm', '.vrb', '.xdv', '.idx', '.ind', '.ilg', '.synctex'
])
const MAX_FILES = 20000

export interface MirrorBuffer {
  path: string
  content: string
}

interface Entry {
  /** Source signature at last copy ("mtime:size"), or content hash for text written from a buffer. */
  sig: string
}

export class ProjectMirror {
  readonly dir: string
  private entries = new Map<string, Entry>()

  constructor(readonly projectRoot: string) {
    const hash = crypto.createHash('sha1').update(path.resolve(projectRoot).toLowerCase()).digest('hex').slice(0, 8)
    this.dir = path.join(os.tmpdir(), 'texide', hash)
  }

  /** Absolute mirror path of a project-relative path. */
  abs(rel: string): string {
    return path.join(this.dir, ...rel.split('/'))
  }

  /**
   * Bring the mirror up to date with the project and the given open buffers.
   * `skipOutputs` are project-relative files the compiler produces (e.g. main.pdf)
   * which must not be overwritten by a stale copy from the project.
   */
  async sync(buffers: MirrorBuffer[], skipOutputs: Set<string>): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true })
    const bufMap = new Map(buffers.map((b) => [b.path, b.content]))
    const seen = new Set<string>()
    let count = 0

    const walk = async (relDir: string): Promise<void> => {
      const absDir = relDir ? path.join(this.projectRoot, ...relDir.split('/')) : this.projectRoot
      let entries
      try {
        entries = await fs.readdir(absDir, { withFileTypes: true })
      } catch {
        return
      }
      if (relDir) await fs.mkdir(this.abs(relDir), { recursive: true })
      for (const e of entries) {
        if (count >= MAX_FILES) return
        const rel = relDir ? `${relDir}/${e.name}` : e.name
        if (e.isDirectory()) {
          if (IGNORED_DIRS.has(e.name)) continue
          await walk(rel)
        } else if (e.isFile()) {
          const lower = e.name.toLowerCase()
          const ext = path.extname(lower)
          if (ARTEFACT_EXT.has(ext) || lower.endsWith('.synctex.gz') || lower.endsWith('.run.xml')) continue
          if (skipOutputs.has(rel)) continue
          count++
          seen.add(rel)
          // Unsaved buffers are written as text; every other file is byte-copied, so
          // non-UTF-8 files (e.g. CP949 CSV from Excel) reach the compiler unchanged.
          const buf = bufMap.get(rel)
          if (buf !== undefined) await this.writeBuffer(rel, buf)
          else await this.copyFile(rel)
        }
      }
    }
    await walk('')

    // Open buffers for files not (yet) on disk.
    for (const [rel, content] of bufMap) {
      if (!seen.has(rel)) {
        seen.add(rel)
        await fs.mkdir(path.dirname(this.abs(rel)), { recursive: true })
        await this.writeBuffer(rel, content)
      }
    }

    // Remove mirror copies of files deleted from the project (only files we copied).
    for (const rel of [...this.entries.keys()]) {
      if (!seen.has(rel)) {
        this.entries.delete(rel)
        await fs.rm(this.abs(rel), { force: true })
      }
    }
  }

  private async writeBuffer(rel: string, content: string): Promise<void> {
    const sig = 'h:' + crypto.createHash('sha1').update(content).digest('hex')
    if (this.entries.get(rel)?.sig === sig) return
    await fs.writeFile(this.abs(rel), content, 'utf8')
    this.entries.set(rel, { sig })
  }

  private async copyFile(rel: string): Promise<void> {
    const src = path.join(this.projectRoot, ...rel.split('/'))
    let st
    try {
      st = await fs.stat(src)
    } catch {
      return
    }
    const sig = `s:${st.mtimeMs}:${st.size}`
    if (this.entries.get(rel)?.sig === sig) return
    await fs.copyFile(src, this.abs(rel))
    this.entries.set(rel, { sig })
  }

  /** Delete the whole mirror (used by "clean build"). */
  async reset(): Promise<void> {
    this.entries.clear()
    await fs.rm(this.dir, { recursive: true, force: true })
  }
}
