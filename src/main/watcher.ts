// Watch the project folder for changes made outside the IDE (git, other editors).
// Our own saves are recognised by content hash and ignored.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { watch, type FSWatcher } from 'chokidar'
import { IGNORED_DIRS } from './workspace'
import { toPosix } from './paths'

import type { FsChange } from '@shared/ipc'

export type { FsChange }
type FsChangeKind = FsChange['kind']

const ARTEFACT = /\.(aux|log|out|toc|lof|lot|fls|fdb_latexmk|bbl|blg|bcf|nav|snm|vrb|xdv|synctex\.gz|synctex\(busy\)|run\.xml)$/i

export class ProjectWatcher {
  private watcher: FSWatcher | null = null
  /** Hash of content we wrote ourselves, per project-relative path. */
  private ownWrites = new Map<string, string>()

  constructor(private onChange: (changes: FsChange[]) => void) {}

  async start(root: string): Promise<void> {
    await this.stop()
    let batch: FsChange[] = []
    let timer: ReturnType<typeof setTimeout> | null = null
    const flush = (): void => {
      timer = null
      const changes = batch
      batch = []
      if (changes.length) this.onChange(changes)
    }
    const watcher = watch(root, {
      ignoreInitial: true,
      ignored: (p: string) => {
        const rel = toPosix(path.relative(root, p))
        if (!rel || rel.startsWith('..')) return false
        return rel.split('/').some((seg) => IGNORED_DIRS.has(seg)) || ARTEFACT.test(rel)
      },
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 }
    })
    watcher.on('all', async (event, abs) => {
      if (!['add', 'change', 'unlink', 'addDir', 'unlinkDir'].includes(event)) return
      const rel = toPosix(path.relative(root, abs))
      if (!rel || rel.startsWith('..')) return
      if (event === 'change' && (await this.isOwnWrite(rel, abs))) return
      batch.push({ kind: event as FsChangeKind, path: rel })
      if (timer) clearTimeout(timer)
      timer = setTimeout(flush, 200)
    })
    this.watcher = watcher
  }

  async stop(): Promise<void> {
    this.ownWrites.clear()
    const w = this.watcher
    this.watcher = null
    if (w) await w.close()
  }

  /** Record content the IDE is about to write so the resulting change event is ignored. */
  noteOwnWrite(rel: string, bytes: string): void {
    this.ownWrites.set(rel, hash(bytes))
  }

  private async isOwnWrite(rel: string, abs: string): Promise<boolean> {
    const expected = this.ownWrites.get(rel)
    if (!expected) return false
    try {
      const current = hash(await fs.readFile(abs, 'utf8'))
      if (current === expected) return true
    } catch {
      /* fall through */
    }
    this.ownWrites.delete(rel)
    return false
  }
}

function hash(s: string): string {
  return crypto.createHash('sha1').update(s).digest('hex')
}
