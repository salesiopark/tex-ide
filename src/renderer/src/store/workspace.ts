import { create } from 'zustand'
import type { ProjectInfo } from '@shared/ipc'

interface WorkspaceState {
  project: ProjectInfo | null
  tabs: string[]
  active: string | null
  dirty: Record<string, boolean>
  /** Open files changed on disk while they had unsaved edits. */
  conflicts: Record<string, boolean>
  status: string
  /** Request to show a file location in the editor (nonce makes repeats distinct). */
  reveal: { path: string; line: number; nonce: number } | null
  setProject(p: ProjectInfo | null): void
  openTab(path: string): void
  closeTab(path: string): void
  setActive(path: string | null): void
  setDirty(path: string, dirty: boolean): void
  setConflict(path: string, conflict: boolean): void
  setStatus(s: string): void
  revealLocation(path: string, line: number): void
}

export const useWorkspace = create<WorkspaceState>((set) => ({
  project: null,
  tabs: [],
  active: null,
  dirty: {},
  conflicts: {},
  status: '',
  reveal: null,
  setProject: (project) =>
    set((s) => (project && s.project && project.root === s.project.root ? { project } : { project, tabs: [], active: null, dirty: {}, conflicts: {} })),
  openTab: (path) => set((s) => ({ tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path], active: path })),
  closeTab: (path) =>
    set((s) => {
      const idx = s.tabs.indexOf(path)
      const tabs = s.tabs.filter((t) => t !== path)
      const active = s.active === path ? (tabs[Math.min(idx, tabs.length - 1)] ?? null) : s.active
      const dirty = { ...s.dirty }
      delete dirty[path]
      return { tabs, active, dirty }
    }),
  setActive: (active) => set({ active }),
  setDirty: (path, d) => set((s) => (s.dirty[path] === d ? s : { dirty: { ...s.dirty, [path]: d } })),
  setConflict: (path, c) => set((s) => (!!s.conflicts[path] === c ? s : { conflicts: { ...s.conflicts, [path]: c } })),
  setStatus: (status) => set({ status }),
  revealLocation: (path, line) =>
    set((s) => ({
      tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path],
      active: path,
      reveal: { path, line, nonce: (s.reveal?.nonce ?? 0) + 1 }
    }))
}))
