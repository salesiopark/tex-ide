// Glue between the editor and the PDF viewer for SyncTeX (forward / inverse search).
// Works both when the PDF viewer is docked in the main window and when it runs in a detached window.
import type { SyncBox } from '@shared/ipc'
import type { PdfViewer } from './PdfViewer'
import { useWorkspace } from '../store/workspace'

export type PdfPaneMode = 'docked' | 'undocked'

let viewer: PdfViewer | null = null
let viewerMode: PdfPaneMode = 'docked'
let statusSink: ((msg: string) => void) | null = null
let cursorProvider: (() => { path: string; line: number; column: number } | null) | null = null

export function registerViewer(v: PdfViewer | null, mode: PdfPaneMode = 'docked', onStatus?: (msg: string) => void): void {
  viewer = v
  viewerMode = mode
  statusSink = onStatus ?? null
  if (v) {
    v.onPageDoubleClick = (page, x, y) => void inverseSync(page, x, y)
  }
}

export function registerCursorProvider(fn: typeof cursorProvider): void {
  cursorProvider = fn
}

/** Highlight SyncTeX boxes in the currently mounted viewer (used for cross-window forward search). */
export function highlightBoxes(boxes: SyncBox[]): void {
  if (boxes.length) viewer?.highlight(boxes)
}

/** Source -> PDF: highlight where the editor cursor is. */
export async function forwardSync(): Promise<void> {
  // Inside the detached PDF window there is no local editor: ask the main window to run forward sync.
  if (!cursorProvider) {
    if (viewerMode === 'undocked') window.texide.requestForwardSync()
    return
  }
  const cur = cursorProvider()
  if (!cur) return
  const boxes = await window.texide.syncForward(cur.path, cur.line, cur.column)
  if (!boxes.length) {
    useWorkspace.getState().setStatus('PDF에서 이 위치를 찾지 못했습니다 (컴파일 후 다시 시도하세요).')
    return
  }
  if (viewer) viewer.highlight(boxes)
  else window.texide.highlightPdf(boxes)
}

/** PDF -> source: open the file and line under a double-clicked point. */
async function inverseSync(page: number, x: number, y: number): Promise<void> {
  const target = await window.texide.syncInverse(page, x, y)
  if (target) {
    if (viewerMode === 'undocked') window.texide.revealSource(target.file, target.line)
    else useWorkspace.getState().revealLocation(target.file, target.line)
  } else {
    const msg = '이 위치에 해당하는 소스를 찾지 못했습니다.'
    if (viewerMode === 'undocked') {
      if (statusSink) statusSink(msg)
      else window.texide.reportStatus(msg)
    } else {
      useWorkspace.getState().setStatus(msg)
    }
  }
}
