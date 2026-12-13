import { useCallback, useEffect, useRef, useState } from 'react'
import { PdfPane } from './components/PdfPane'
import { useCompile } from './store/compile'
import { useView } from './store/view'
import { highlightBoxes } from './pdf/sync'
import { printPdf } from './pdf/print'

export function PdfWindowApp(): React.JSX.Element {
  const projectRootRef = useRef<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleStatus = useCallback((msg: string) => {
    window.texide.reportStatus(msg)
    setNotice(msg)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, 3500)
  }, [])

  useEffect(() => {
    let active = true
    void Promise.all([
      window.texide.getProject(),
      window.texide.getPdfState(),
      window.texide.getCompileStatus(),
      window.texide.getLastCompileResult()
    ]).then(([p, pdfState, status, last]) => {
      if (!active) return
      projectRootRef.current = p?.root ?? null
      document.title = p ? `PDF 미리보기 — ${p.name} — TeX IDE` : 'PDF 미리보기 — TeX IDE'
      if (pdfState.inverted !== null) useView.getState().setPdfInverted(pdfState.inverted, false)
      useView.getState().setPdfDocked(false, pdfState.viewState)
      useCompile.getState().setStatus(status)
      if (p && last && last.projectRoot === p.root) useCompile.getState().setResult(last)
    })

    const offProject = window.texide.onProjectChanged((p) => {
      const nextRoot = p?.root ?? null
      if (nextRoot !== projectRootRef.current) {
        projectRootRef.current = nextRoot
        useCompile.getState().clear()
      }
      document.title = p ? `PDF 미리보기 — ${p.name} — TeX IDE` : 'PDF 미리보기 — TeX IDE'
    })
    const offStatus = window.texide.onCompileStatus((s) => useCompile.getState().setStatus(s))
    const offResult = window.texide.onCompileResult((r) => {
      if (r.projectRoot === projectRootRef.current) useCompile.getState().setResult(r)
    })
    const offInverted = window.texide.onPdfInvertedChanged((inv) => useView.getState().setPdfInverted(inv, false))
    const offHighlight = window.texide.onPdfHighlight((boxes) => highlightBoxes(boxes))
    const offMenu = window.texide.onMenuCommand((cmd) => {
      if (cmd === 'print') void printPdf(handleStatus)
    })

    return () => {
      active = false
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
      offProject()
      offStatus()
      offResult()
      offInverted()
      offHighlight()
      offMenu()
    }
  }, [handleStatus])

  return (
    <div className="app pdf-window">
      <PdfPane mode="undocked" onStatus={handleStatus} notice={notice} />
    </div>
  )
}
