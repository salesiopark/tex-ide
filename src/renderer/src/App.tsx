import { useEffect, useRef } from 'react'
import { Group, Panel, Separator, useGroupRef, usePanelRef } from 'react-resizable-panels'
import { Toolbar } from './components/Toolbar'
import { ActivityBar } from './components/ActivityBar'
import { SidePanel } from './components/SidePanel'
import { EditorPane } from './components/EditorPane'
import { PdfPane } from './components/PdfPane'
import { ProblemsPanel } from './components/ProblemsPanel'
import { closeAllDocuments, handleExternalChanges } from './editor/documents'
import { forwardSync } from './pdf/sync'
import { useWorkspace } from './store/workspace'
import { useCompile } from './store/compile'
import { useView, type SideView } from './store/view'
import { runCommand } from './commands'

export function App(): React.JSX.Element {
  const setProject = useWorkspace((s) => s.setProject)
  const mainGroupRef = useGroupRef()
  const sideRef = usePanelRef()
  const lastPdfPctRef = useRef(45)
  const prevDockedRef = useRef<boolean | null>(null)
  const sideView = useView((s) => s.sideView)
  const sideCollapsed = useView((s) => s.sideCollapsed)
  const pdfDocked = useView((s) => s.pdfDocked)

  // Activity bar: another view switches the side bar; the shown view's button folds it away.
  const selectSide = (v: SideView): void => {
    const panel = sideRef.current
    const { setSideView, setSideCollapsed } = useView.getState()
    // onResize also tracks folding by dragging; set the state here too so the buttons update at once.
    if (panel?.isCollapsed()) {
      setSideView(v)
      panel.expand()
      setSideCollapsed(false)
    } else if (v === sideView && panel) {
      panel.collapse()
      setSideCollapsed(true)
    } else setSideView(v)
  }

  useEffect(() => {
    // A reloaded renderer (e.g. dev HMR) replays the last result so the PDF is not lost.
    void window.texide.getProject().then(async (p) => {
      if (!p) return
      setProject(p)
      const last = await window.texide.getLastCompileResult()
      if (last && last.projectRoot === p.root) useCompile.getState().setResult(last)
    })
    void window.texide.getCompileSettings().then((s) => useCompile.getState().setSettings(s))
    void window.texide.getCompileStatus().then((s) => useCompile.getState().setStatus(s))
    void window.texide.getPdfState().then((st) => {
      useView.getState().setPdfDocked(st.docked, st.docked ? null : st.viewState)
      if (st.inverted !== null) useView.getState().setPdfInverted(st.inverted, false)
    })

    const offProject = window.texide.onProjectChanged((p) => {
      const current = useWorkspace.getState().project
      if (!p || !current || p.root !== current.root) {
        closeAllDocuments()
        useCompile.getState().clear()
      }
      setProject(p)
    })
    const offStatus = window.texide.onCompileStatus((s) => useCompile.getState().setStatus(s))
    const offResult = window.texide.onCompileResult((r) => {
      // Drop results that belong to a project we already left.
      if (r.projectRoot === useWorkspace.getState().project?.root) useCompile.getState().setResult(r)
    })
    const offMenu = window.texide.onMenuCommand(runCommand)
    const offFiles = window.texide.onFilesChanged((changes) => void handleExternalChanges(changes))
    const offDock = window.texide.onPdfDockChanged(({ docked, viewState }) => {
      useView.getState().setPdfDocked(docked, viewState)
    })
    const offInverted = window.texide.onPdfInvertedChanged((inv) => {
      useView.getState().setPdfInverted(inv, false)
    })
    const offForwardReq = window.texide.onForwardSyncRequest(() => {
      void forwardSync()
    })
    const offReveal = window.texide.onRevealSource(({ file, line }) => {
      useWorkspace.getState().revealLocation(file, line)
    })
    const offStatusMsg = window.texide.onStatusMessage((msg) => {
      useWorkspace.getState().setStatus(msg)
    })
    return () => {
      offMenu()
      offFiles()
      offProject()
      offStatus()
      offResult()
      offDock()
      offInverted()
      offForwardReq()
      offReveal()
      offStatusMsg()
    }
  }, [setProject])

  // Restore the user's previous docked split ratio when re-docking the PDF pane.
  useEffect(() => {
    const prev = prevDockedRef.current
    prevDockedRef.current = pdfDocked
    if (prev === false && pdfDocked) {
      const pdfPct = Math.min(75, Math.max(15, lastPdfPctRef.current))
      requestAnimationFrame(() => {
        try {
          mainGroupRef.current?.setLayout({ left: 100 - pdfPct, pdf: pdfPct })
        } catch {
          // Ignore if panel layout is not yet settled.
        }
      })
    }
  }, [pdfDocked, mainGroupRef])

  return (
    <div className="app">
      <Toolbar />
      <div className="workbench">
      <ActivityBar view={sideView} open={!sideCollapsed} onSelect={selectSide} />
      <Group
        orientation="horizontal"
        className="main-group"
        groupRef={mainGroupRef}
        onLayoutChanged={(layout, meta) => {
          if (meta.isUserInteraction && typeof layout.pdf === 'number' && layout.pdf >= 15 && layout.pdf <= 75) {
            lastPdfPctRef.current = layout.pdf
          }
        }}
      >
        <Panel id="left" defaultSize="55" minSize="25">
          <Group orientation="vertical">
            <Panel id="top" defaultSize="78" minSize="30">
              <Group orientation="horizontal">
                <Panel
                  id="tree"
                  defaultSize="26"
                  minSize="12"
                  collapsible
                  panelRef={sideRef}
                  onResize={(size) => useView.getState().setSideCollapsed(size.inPixels < 1)}
                >
                  <SidePanel />
                </Panel>
                <Separator className="sep-v" />
                <Panel id="editor" defaultSize="74" minSize="30">
                  <EditorPane />
                </Panel>
              </Group>
            </Panel>
            <Separator className="sep-h" />
            <Panel id="problems" defaultSize="22" minSize="5" collapsible>
              <ProblemsPanel />
            </Panel>
          </Group>
        </Panel>
        {pdfDocked && <Separator className="sep-v" />}
        {pdfDocked && (
          <Panel id="pdf" defaultSize="45" minSize="15">
            <PdfPane mode="docked" />
          </Panel>
        )}
      </Group>
      </div>
    </div>
  )
}
