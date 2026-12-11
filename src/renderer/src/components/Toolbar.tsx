import type { EngineSetting } from '@shared/ipc'
import { closeAllDocuments, saveAll } from '../editor/documents'
import { useWorkspace } from '../store/workspace'
import { useCompile } from '../store/compile'

export function Toolbar(): React.JSX.Element {
  const { project, setProject, status, setStatus } = useWorkspace()
  const { status: cstatus, last, settings, setSettings } = useCompile()

  const openFolder = async (): Promise<void> => {
    const info = await window.texide.openProjectDialog()
    if (info) {
      closeAllDocuments()
      useCompile.getState().clear()
      setProject(info)
      setSettings(await window.texide.getCompileSettings())
      setStatus(`프로젝트 열림: ${info.root}`)
    }
  }

  const changeRoot = async (value: string): Promise<void> => {
    const info = await window.texide.setRootFile(value === '__auto__' ? null : value)
    if (info) setProject(info)
  }

  const changeEngine = async (engine: EngineSetting): Promise<void> => {
    setSettings(await window.texide.setCompileSettings({ engine }))
  }

  const toggleAuto = async (): Promise<void> => {
    setSettings(await window.texide.setCompileSettings({ autoCompile: !settings.autoCompile }))
  }

  const errors = last?.diagnostics.filter((d) => d.severity === 'error').length ?? 0
  const warnings = last?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0
  let badge: React.JSX.Element | null = null
  if (cstatus.state === 'running') badge = <span className="cbadge busy">⟳ {cstatus.kind === 'full' ? '정식' : '빠른'} 컴파일 중 ({cstatus.engine})</span>
  else if (last && errors > 0) badge = <span className="cbadge err">✗ 오류 {errors}개</span>
  else if (last) badge = <span className="cbadge ok">✓ {(last.durationMs / 1000).toFixed(1)}s{warnings ? ` · 경고 ${warnings}` : ''}</span>

  return (
    <div className="toolbar">
      <button onClick={openFolder}>폴더 열기</button>
      <button onClick={() => void saveAll().then(() => setStatus('모두 저장됨'))} disabled={!project}>
        모두 저장
      </button>
      <span className="sep" />
      <button className="primary" onClick={() => window.texide.compile('full')} disabled={!project?.rootFile} title="정식 컴파일 (latexmk)">
        ▶ 컴파일
      </button>
      <label className="tb-label">
        엔진
        <select value={settings.engine} onChange={(e) => void changeEngine(e.target.value as EngineSetting)} disabled={!project}>
          <option value="auto">자동{last && settings.engine === 'auto' ? ` (${last.engine})` : ''}</option>
          <option value="pdflatex">pdfLaTeX</option>
          <option value="xelatex">XeLaTeX</option>
          <option value="lualatex">LuaLaTeX</option>
        </select>
      </label>
      <label className="tb-label toggle" title="입력을 멈추면 자동으로 빠른 컴파일">
        <input type="checkbox" checked={settings.autoCompile} onChange={() => void toggleAuto()} />
        자동 컴파일
      </label>
      <label className="tb-label">
        루트
        <select
          value={project?.rootPinned ? (project.rootFile ?? '__auto__') : '__auto__'}
          onChange={(e) => void changeRoot(e.target.value)}
          disabled={!project}
        >
          <option value="__auto__">
            자동 ({project?.rootPinned ? '감지' : `${project?.rootFile ?? '없음'}${project?.rootSource === 'magic' ? ' · % !TEX root' : ''}`})
          </option>
          {project?.rootCandidates.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      {badge}
      <span className="spacer" />
      <span className="status">{status}</span>
    </div>
  )
}
