import { create } from 'zustand'

const INVERT_KEY = 'texide.pdfInverted'
const SIDE_KEY = 'texide.sideView'

export type SideView = 'files' | 'outline' | 'labels' | 'templates'
const SIDE_VIEWS: SideView[] = ['files', 'outline', 'labels', 'templates']

interface ViewState {
  /** PDF viewer shows inverted colours (dark pages). Printing is never inverted. */
  pdfInverted: boolean
  togglePdfInverted(): void
  /** What the left side bar shows (activity bar selection). */
  sideView: SideView
  sideCollapsed: boolean
  setSideView(v: SideView): void
  setSideCollapsed(c: boolean): void
}

const savedSide = localStorage.getItem(SIDE_KEY) as SideView | null

export const useView = create<ViewState>((set, get) => ({
  pdfInverted: localStorage.getItem(INVERT_KEY) === '1',
  togglePdfInverted: () => {
    const next = !get().pdfInverted
    localStorage.setItem(INVERT_KEY, next ? '1' : '0')
    set({ pdfInverted: next })
  },
  sideView: savedSide && SIDE_VIEWS.includes(savedSide) ? savedSide : 'files',
  sideCollapsed: false,
  setSideView: (sideView) => {
    localStorage.setItem(SIDE_KEY, sideView)
    set({ sideView })
  },
  setSideCollapsed: (sideCollapsed) => set((s) => (s.sideCollapsed === sideCollapsed ? s : { sideCollapsed }))
}))
