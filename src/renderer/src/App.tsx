import { useEffect } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { Toolbar } from './components/Toolbar'
import { TemplateBar } from './components/TemplateBar'
import { FileTree } from './components/FileTree'
import { EditorPane } from './components/EditorPane'
import { PdfPane } from './components/PdfPane'
import { ProblemsPanel } from './components/ProblemsPanel'
import { closeAllDocuments, handleExternalChanges } from './editor/documents'
import { useWorkspace } from './store/workspace'
import { useCompile } from './store/compile'
import { runCommand } from './commands'

export function App(): React.JSX.Element {
  const setProject = useWorkspace((s) => s.setProject)

  useEffect(() => {
    // A reloaded renderer (e.g. dev HMR) replays the last result so the PDF is not lost.
    void window.texide.getProject().then(async (p) => {
      if (!p) return
      setProject(p)
      const last = await window.texide.getLastCompileResult()
      if (last && last.projectRoot === p.root) useCompile.getState().setResult(last)
    })
    void window.texide.getCompileSettings().then((s) => useCompile.getState().setSettings(s))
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
    return () => {
      offMenu()
      offFiles()
      offProject()
      offStatus()
      offResult()
    }
  }, [setProject])

  return (
    <div className="app">
      <Toolbar />
      <TemplateBar />
      <Group orientation="horizontal" className="main-group">
        <Panel id="left" defaultSize="55" minSize="25">
          <Group orientation="vertical">
            <Panel id="top" defaultSize="78" minSize="30">
              <Group orientation="horizontal">
                <Panel id="tree" defaultSize="22" minSize="10" collapsible>
                  <FileTree />
                </Panel>
                <Separator className="sep-v" />
                <Panel id="editor" defaultSize="78" minSize="30">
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
        <Separator className="sep-v" />
        <Panel id="pdf" defaultSize="45" minSize="15">
          <PdfPane />
        </Panel>
      </Group>
    </div>
  )
}
