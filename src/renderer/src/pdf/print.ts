// Print the current PDF: render every page to an image at print resolution, show
// only those images under @media print, and open the system print dialog.
import { openPdf } from './PdfViewer'
import { useCompile } from '../store/compile'
import { useWorkspace } from '../store/workspace'

const PRINT_DPI = 200
let printing = false

export async function printPdf(onStatus?: (msg: string) => void): Promise<void> {
  const setStatus = onStatus ?? useWorkspace.getState().setStatus
  const bytes = useCompile.getState().pdf
  if (!bytes) {
    setStatus('인쇄할 PDF가 없습니다. 먼저 컴파일하세요.')
    return
  }
  if (printing) return
  printing = true
  const task = openPdf(bytes)
  const urls: string[] = []
  const root = document.createElement('div')
  root.id = 'print-root'
  try {
    const doc = await task.promise
    const scale = PRINT_DPI / 72
    let first: { w: number; h: number } | null = null
    for (let i = 1; i <= doc.numPages; i++) {
      setStatus(`인쇄 준비 중… ${i} / ${doc.numPages}쪽`)
      const page = await doc.getPage(i)
      const base = page.getViewport({ scale: 1 })
      if (!first) first = { w: base.width, h: base.height }
      const vp = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      await page.render({ canvas, viewport: vp, background: '#ffffff' }).promise
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
      canvas.width = canvas.height = 0
      page.cleanup()
      if (!blob) throw new Error('페이지 이미지를 만들지 못했습니다.')
      const url = URL.createObjectURL(blob)
      urls.push(url)
      const img = document.createElement('img')
      img.src = url
      root.appendChild(img)
    }
    document.body.appendChild(root)
    await Promise.all(Array.from(root.querySelectorAll('img'), (img) => img.decode()))
    setStatus('인쇄 대화상자를 열었습니다.')
    const res = await window.texide.print({ widthPt: first!.w, heightPt: first!.h })
    setStatus(res.success ? `인쇄를 보냈습니다 (${doc.numPages}쪽).` : res.reason === 'cancelled' ? '인쇄를 취소했습니다.' : `인쇄 실패: ${res.reason ?? '알 수 없는 오류'}`)
  } catch (e) {
    setStatus(`인쇄 실패: ${(e as Error).message}`)
  } finally {
    root.remove()
    for (const u of urls) URL.revokeObjectURL(u)
    void task.destroy()
    printing = false
  }
}
