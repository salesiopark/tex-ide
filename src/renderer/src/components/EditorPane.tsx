import { useEffect, useRef } from 'react'
import { monaco } from '../editor/monaco'
import { closeDocument, getModel, isDirty, openDocument, reloadFromDisk, saveDocument } from '../editor/documents'
import { forwardSync, registerCursorProvider } from '../pdf/sync'
import { registerTemplateEditor } from '../editor/templates'
import { useWorkspace } from '../store/workspace'

const FONT_KEY = 'texide.editorFontSize'
const FONT_MIN = 8
const FONT_MAX = 40
const FONT_DEFAULT = 14

function savedFontSize(): number {
  const n = Number(localStorage.getItem(FONT_KEY))
  return Number.isFinite(n) && n >= FONT_MIN && n <= FONT_MAX ? n : FONT_DEFAULT
}

export function EditorPane(): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const viewStates = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>())
  const { tabs, active, dirty, conflicts, setActive, closeTab, setStatus, setConflict } = useWorkspace()
  const reveal = useWorkspace((s) => s.reveal)

  // Create the editor once.
  useEffect(() => {
    const editor = monaco.editor.create(hostRef.current!, {
      model: null,
      theme: 'texide-dark',
      automaticLayout: true,
      fontSize: savedFontSize(),
      fontFamily: "'Cascadia Code', Consolas, 'D2Coding', monospace",
      wordWrap: 'on',
      minimap: { enabled: false },
      renderWhitespace: 'selection',
      scrollBeyondLastLine: false,
      unicodeHighlight: { ambiguousCharacters: false }
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const path = useWorkspace.getState().active
      if (path) void saveDocument(path).then(() => setStatus(`저장됨: ${path}`))
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyJ, () => void forwardSync())
    editor.addAction({
      id: 'texide.forwardSync',
      label: 'PDF에서 이 위치 보기',
      contextMenuGroupId: 'navigation',
      run: () => void forwardSync()
    })
    registerCursorProvider(() => {
      const model = editor.getModel()
      const pos = editor.getPosition()
      if (!model || !pos) return null
      return { path: model.uri.path.slice(1), line: pos.lineNumber, column: pos.column - 1 }
    })
    // Ctrl+wheel (and Ctrl+= / Ctrl+- / Ctrl+0) changes the editor font size; remembered across runs.
    const setFontSize = (size: number): void => {
      const next = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(size)))
      editor.updateOptions({ fontSize: next })
      localStorage.setItem(FONT_KEY, String(next))
    }
    const currentFont = (): number => editor.getOption(monaco.editor.EditorOption.fontSize)
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey || e.deltaY === 0) return
      e.preventDefault()
      e.stopPropagation()
      setFontSize(currentFont() + (e.deltaY < 0 ? 1 : -1))
    }
    const host = hostRef.current!
    host.addEventListener('wheel', onWheel, { passive: false, capture: true })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Equal, () => setFontSize(currentFont() + 1))
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Minus, () => setFontSize(currentFont() - 1))
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Digit0, () => setFontSize(FONT_DEFAULT))

    registerTemplateEditor(editor)
    editorRef.current = editor
    return () => {
      registerTemplateEditor(null)
      host.removeEventListener('wheel', onWheel, { capture: true })
      registerCursorProvider(null)
      editor.dispose()
    }
  }, [setStatus])

  // Switch model when the active tab changes, keeping per-file view state.
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const prevModel = editor.getModel()
    if (prevModel) {
      const prevPath = prevModel.uri.path.slice(1)
      viewStates.current.set(prevPath, editor.saveViewState())
    }
    if (!active) {
      editor.setModel(null)
      return
    }
    let cancelled = false
    void openDocument(active)
      .then((model) => {
        if (cancelled) return
        editor.setModel(model)
        window.texide.setActiveFile(active)
        const vs = viewStates.current.get(active)
        if (vs) editor.restoreViewState(vs)
        editor.focus()
      })
      .catch((e: Error) => setStatus(`파일을 열 수 없습니다: ${e.message}`))
    return () => {
      cancelled = true
    }
  }, [active, setStatus])

  // Jump to a location requested by the problems panel (after the model is loaded).
  useEffect(() => {
    if (!reveal) return
    let cancelled = false
    void openDocument(reveal.path).then(() => {
      const editor = editorRef.current
      if (cancelled || !editor || editor.getModel()?.uri.path.slice(1) !== reveal.path) return
      editor.revealLineInCenter(reveal.line)
      editor.setPosition({ lineNumber: reveal.line, column: 1 })
      editor.focus()
    })
    return () => {
      cancelled = true
    }
  }, [reveal])

  const onClose = (path: string, e: React.MouseEvent): void => {
    e.stopPropagation()
    if (isDirty(path) && !window.confirm(`${path} 의 저장하지 않은 변경을 버릴까요?`)) return
    viewStates.current.delete(path)
    if (getModel(path)) closeDocument(path)
    closeTab(path)
  }

  return (
    <div className="pane editor-pane">
      <div className="tabs">
        {tabs.map((t) => (
          <div key={t} className={`tab ${t === active ? 'active' : ''}`} onClick={() => setActive(t)} title={t}>
            <span>{t.split('/').pop()}</span>
            {dirty[t] && <span className="dot">●</span>}
            <button className="tab-close" onClick={(e) => onClose(t, e)} aria-label="닫기">
              ×
            </button>
          </div>
        ))}
      </div>
      {active && conflicts[active] && (
        <div className="conflict-bar">
          <span>이 파일이 IDE 밖에서 바뀌었습니다. 저장하지 않은 편집이 있습니다.</span>
          <button onClick={() => void reloadFromDisk(active).then(() => setStatus(`디스크 내용으로 다시 불러옴: ${active}`))}>
            디스크 내용 불러오기
          </button>
          <button onClick={() => setConflict(active, false)}>내 편집 유지</button>
        </div>
      )}
      <div className="editor-host" ref={hostRef} />
      {!active && <div className="empty-hint">파일 트리에서 파일을 선택하세요.</div>}
    </div>
  )
}
