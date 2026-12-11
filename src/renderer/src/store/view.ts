import { create } from 'zustand'

const INVERT_KEY = 'texide.pdfInverted'

interface ViewState {
  /** PDF viewer shows inverted colours (dark pages). Printing is never inverted. */
  pdfInverted: boolean
  togglePdfInverted(): void
}

export const useView = create<ViewState>((set, get) => ({
  pdfInverted: localStorage.getItem(INVERT_KEY) === '1',
  togglePdfInverted: () => {
    const next = !get().pdfInverted
    localStorage.setItem(INVERT_KEY, next ? '1' : '0')
    set({ pdfInverted: next })
  }
}))
