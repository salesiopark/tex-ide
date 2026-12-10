import { create } from 'zustand'
import type { CompileResult, CompileSettings, CompileStatus, Diagnostic } from '@shared/ipc'

interface CompileState {
  status: CompileStatus
  /** Last result (without PDF bytes, which go straight to the viewer). */
  last: (Omit<CompileResult, 'pdf'> & { pdfUpdated: boolean }) | null
  diagnostics: Diagnostic[]
  settings: CompileSettings
  /** Latest PDF bytes and a counter bumped on every new PDF. */
  pdf: Uint8Array | null
  pdfVersion: number
  setStatus(s: CompileStatus): void
  setResult(r: CompileResult): void
  setSettings(s: CompileSettings): void
  clear(): void
}

export const useCompile = create<CompileState>((set, get) => ({
  status: { state: 'idle' },
  last: null,
  diagnostics: [],
  settings: { engine: 'auto', autoCompile: true },
  pdf: null,
  pdfVersion: 0,
  setStatus: (status) => set({ status }),
  setResult: (r) => {
    if (get().last && r.seq < get().last!.seq) return
    const { pdf, ...rest } = r
    set((s) => ({
      last: { ...rest, pdfUpdated: !!pdf },
      diagnostics: r.diagnostics,
      ...(pdf ? { pdf, pdfVersion: s.pdfVersion + 1 } : {})
    }))
  },
  setSettings: (settings) => set({ settings }),
  clear: () => set({ last: null, diagnostics: [], pdf: null, pdfVersion: 0, status: { state: 'idle' } })
}))
