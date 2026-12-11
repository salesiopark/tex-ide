// Glue between the editor and the PDF viewer for SyncTeX (forward / inverse search).
import type { PdfViewer } from './PdfViewer'
import { useWorkspace } from '../store/workspace'

let viewer: PdfViewer | null = null
let cursorProvider: (() => { path: string; line: number; column: number } | null) | null = null

export function registerViewer(v: PdfViewer | null): void {
  viewer = v
  if (v) {
    v.onPageDoubleClick = (page, x, y) => void inverseSync(page, x, y)
  }
}

export function registerCursorProvider(fn: typeof cursorProvider): void {
  cursorProvider = fn
}

/** Source -> PDF: highlight where the editor cursor is. */
export async function forwardSync(): Promise<void> {
  const cur = cursorProvider?.()
  if (!cur || !viewer) return
  const boxes = await window.texide.syncForward(cur.path, cur.line, cur.column)
  if (boxes.length) viewer.highlight(boxes)
  else useWorkspace.getState().setStatus('PDF에서 이 위치를 찾지 못했습니다 (컴파일 후 다시 시도하세요).')
}

/** PDF -> source: open the file and line under a double-clicked point. */
async function inverseSync(page: number, x: number, y: number): Promise<void> {
  const target = await window.texide.syncInverse(page, x, y)
  if (target) useWorkspace.getState().revealLocation(target.file, target.line)
  else useWorkspace.getState().setStatus('이 위치에 해당하는 소스를 찾지 못했습니다.')
}
