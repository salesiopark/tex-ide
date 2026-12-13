import { useEffect, useRef, useState } from 'react'
import { PdfViewer, type ViewerState } from '../pdf/PdfViewer'
import { useCompile } from '../store/compile'
import { forwardSync, registerViewer, type PdfPaneMode } from '../pdf/sync'
import { printPdf } from '../pdf/print'
import { useView } from '../store/view'

export interface PdfPaneProps {
  mode?: PdfPaneMode
  onStatus?: (msg: string) => void
  notice?: string | null
}

export function PdfPane({ mode = 'docked', onStatus, notice = null }: PdfPaneProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<PdfViewer | null>(null)
  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus
  const [vs, setVs] = useState<ViewerState>({ page: 0, pages: 0, zoomLabel: '폭 맞춤' })
  const pdfVersion = useCompile((s) => s.pdfVersion)
  const last = useCompile((s) => s.last)
  const status = useCompile((s) => s.status)
  const inverted = useView((s) => s.pdfInverted)
  const toggleInverted = useView((s) => s.togglePdfInverted)

  useEffect(() => {
    const viewer = new PdfViewer(hostRef.current!)
    let viewReportTimer: ReturnType<typeof setTimeout> | null = null
    viewer.onState = setVs
    viewer.onViewChange = (v) => {
      if (viewReportTimer) clearTimeout(viewReportTimer)
      viewReportTimer = setTimeout(() => {
        viewReportTimer = null
        window.texide.reportPdfViewState(v)
      }, 200)
    }
    viewerRef.current = viewer
    registerViewer(viewer, mode, (msg) => onStatusRef.current?.(msg))

    const flushViewState = (): void => {
      if (viewReportTimer) {
        clearTimeout(viewReportTimer)
        viewReportTimer = null
      }
      const cur = viewer.getViewState()
      if (cur) window.texide.reportPdfViewState(cur)
    }
    window.addEventListener('beforeunload', flushViewState)

    const pending = useView.getState().consumePendingPdfView()
    if (pending) viewer.setInitialView(pending)
    const pdf = useCompile.getState().pdf
    if (pdf) void viewer.load(pdf)

    return () => {
      flushViewState()
      window.removeEventListener('beforeunload', flushViewState)
      registerViewer(null)
      viewer.destroy()
      viewerRef.current = null
    }
  }, [mode])

  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer) return
    const pdf = useCompile.getState().pdf
    if (pdf) {
      const pending = useView.getState().consumePendingPdfView()
      if (pending) viewer.setInitialView(pending)
      void viewer.load(pdf)
    } else {
      viewer.clear()
    }
  }, [pdfVersion])

  const errors = last?.diagnostics.filter((d) => d.severity === 'error').length ?? 0

  return (
    <div className="pane pdf-pane">
      <div className="pane-header pdf-header">
        <span>PDF 미리보기</span>
        <span className="spacer" />
        <button className="icon-btn" onClick={() => void forwardSync()} title="편집기 커서 위치를 PDF에서 보기 (Ctrl+Alt+J) · PDF 더블클릭 = 소스로 이동">
          ⇢ 커서 위치
        </button>
        {vs.pages > 0 && (
          <span className="pdf-pageinfo">
            {vs.page} / {vs.pages}
          </span>
        )}
        <button
          className={`icon-btn${inverted ? ' active' : ''}`}
          onClick={toggleInverted}
          title="PDF 색 반전 (Ctrl+Shift+D) — 인쇄에는 적용되지 않습니다"
          aria-pressed={inverted}
        >
          ◐ 반전
        </button>
        <button className="icon-btn" onClick={() => void printPdf(onStatus)} title="PDF 인쇄 (Ctrl+P)" disabled={pdfVersion === 0}>
          🖨 인쇄
        </button>
        <button className="icon-btn" onClick={() => viewerRef.current?.zoomOut()} title="축소">
          −
        </button>
        <button className="icon-btn zoom-label" onClick={() => viewerRef.current?.fitWidth()} title="폭 맞춤">
          {vs.zoomLabel}
        </button>
        <button className="icon-btn" onClick={() => viewerRef.current?.zoomIn()} title="확대">
          +
        </button>
        {mode === 'docked' ? (
          <button
            className="icon-btn"
            onClick={() => void window.texide.undockPdf(viewerRef.current?.getViewState() ?? null)}
            title="PDF 뷰어를 별도 창으로 분리 (Ctrl+Shift+U)"
          >
            ⧉ 분리
          </button>
        ) : (
          <button
            className="icon-btn"
            onClick={() => void window.texide.dockPdf(viewerRef.current?.getViewState() ?? null)}
            title="PDF 뷰어를 메인 창에 다시 붙이기 (Ctrl+Shift+U) · 창을 닫아도 자동으로 도킹됩니다"
          >
            ⮌ 도킹
          </button>
        )}
      </div>
      <div className={`pdf-scroll${inverted ? ' inverted' : ''}`} ref={hostRef} />
      {pdfVersion === 0 && (
        <div className="empty-hint pdf-empty">
          {status.state === 'running' ? '첫 컴파일 중…' : last ? '컴파일에 실패해 표시할 PDF가 없습니다. 아래 문제 패널을 확인하세요.' : 'PDF가 아직 없습니다.'}
        </div>
      )}
      <div className="pdf-badges">
        {last && errors > 0 && pdfVersion > 0 && (
          <div className="pdf-badge error" title={last.pdfUpdated ? '오류가 있지만 PDF가 생성되었습니다' : '마지막으로 생성된 PDF를 표시하고 있습니다'}>
            오류 {errors}개{last.pdfUpdated ? '' : ' — 이전 PDF 표시 중'}
          </div>
        )}
        {status.state === 'running' && pdfVersion > 0 && <div className="pdf-badge busy">컴파일 중…</div>}
        {notice && <div className="pdf-badge info">{notice}</div>}
      </div>
    </div>
  )
}
