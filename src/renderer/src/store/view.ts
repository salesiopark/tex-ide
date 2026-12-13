import { create } from 'zustand'
import type { PdfViewState } from '@shared/ipc'

const INVERT_KEY = 'texide.pdfInverted'
const SIDE_KEY = 'texide.sideView'

export type SideView = 'files' | 'outline' | 'labels' | 'templates'
const SIDE_VIEWS: SideView[] = ['files', 'outline', 'labels', 'templates']

interface ViewState {
  /** PDF viewer shows inverted colours (dark pages). Printing is never inverted. */
  pdfInverted: boolean
  setPdfInverted(inverted: boolean, broadcast?: boolean): void
  togglePdfInverted(): void
  /** True when the PDF pane is docked inside the main window; false when in a separate window. */
  pdfDocked: boolean
  /** View snapshot to restore when the PDF pane mounts after a dock/undock transition. */
  pendingPdfView: PdfViewState | null
  setPdfDocked(docked: boolean, viewState?: PdfViewState | null): void
  consumePendingPdfView(): PdfViewState | null
  /** What the left side bar shows (activity bar selection). */
  sideView: SideView
  sideCollapsed: boolean
  setSideView(v: SideView): void
  setSideCollapsed(c: boolean): void
}

const savedSide = localStorage.getItem(SIDE_KEY) as SideView | null
const initialDocked = new URLSearchParams(window.location.search).get('pdfDocked') !== '0'

export const useView = create<ViewState>((set, get) => ({
  pdfInverted: localStorage.getItem(INVERT_KEY) === '1',
  setPdfInverted: (pdfInverted, broadcast = false) => {
    localStorage.setItem(INVERT_KEY, pdfInverted ? '1' : '0')
    set((s) => (s.pdfInverted === pdfInverted ? s : { pdfInverted }))
    if (broadcast) window.texide.setPdfInverted(pdfInverted)
  },
  togglePdfInverted: () => {
    get().setPdfInverted(!get().pdfInverted, true)
  },
  pdfDocked: initialDocked,
  pendingPdfView: null,
  setPdfDocked: (pdfDocked, viewState) =>
    set((s) => ({
      pdfDocked,
      pendingPdfView: viewState !== undefined ? viewState : s.pendingPdfView
    })),
  consumePendingPdfView: () => {
    const v = get().pendingPdfView
    if (v) set({ pendingPdfView: null })
    return v
  },
  sideView: savedSide && SIDE_VIEWS.includes(savedSide) ? savedSide : 'files',
  sideCollapsed: false,
  setSideView: (sideView) => {
    localStorage.setItem(SIDE_KEY, sideView)
    set({ sideView })
  },
  setSideCollapsed: (sideCollapsed) => set((s) => (s.sideCollapsed === sideCollapsed ? s : { sideCollapsed }))
}))
