import type { BufferUpdate } from '@shared/ipc'

/**
 * Main-process copy of the editor buffers (DESIGN.md §8 "BufferMirror").
 * The renderer owns editing and undo; it pushes every change here with a
 * monotonically increasing revision. Compilation, AI read_file and search
 * read from this mirror (open files) or from disk (closed files).
 */
export class BufferMirror {
  private buffers = new Map<string, BufferUpdate>()
  private listeners = new Set<(u: BufferUpdate, prev: BufferUpdate | undefined) => void>()

  update(u: BufferUpdate): void {
    const prev = this.buffers.get(u.path)
    if (prev && prev.revision > u.revision) return // stale message
    this.buffers.set(u.path, u)
    for (const l of this.listeners) l(u, prev)
  }

  close(path: string): void {
    this.buffers.delete(path)
  }

  clear(): void {
    this.buffers.clear()
  }

  get(path: string): BufferUpdate | undefined {
    return this.buffers.get(path)
  }

  /** Buffers whose content differs from disk. */
  dirty(): BufferUpdate[] {
    return [...this.buffers.values()].filter((b) => b.dirty)
  }

  onUpdate(listener: (u: BufferUpdate, prev: BufferUpdate | undefined) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
