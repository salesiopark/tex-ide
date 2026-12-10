import { useState } from 'react'
import { useCompile } from '../store/compile'
import { useWorkspace } from '../store/workspace'

const ICON = { error: '⛔', warning: '⚠', info: 'ℹ' } as const

export function ProblemsPanel(): React.JSX.Element {
  const [tab, setTab] = useState<'problems' | 'log'>('problems')
  const [showInfo, setShowInfo] = useState(false)
  const last = useCompile((s) => s.last)
  const diagnostics = useCompile((s) => s.diagnostics)
  const revealLocation = useWorkspace((s) => s.revealLocation)
  const shown = diagnostics.filter((d) => showInfo || d.severity !== 'info')
  const count = (sev: string): number => diagnostics.filter((d) => d.severity === sev).length

  return (
    <div className="pane problems-pane">
      <div className="pane-header problems-header">
        <button className={`ptab ${tab === 'problems' ? 'active' : ''}`} onClick={() => setTab('problems')}>
          문제 <span className="count err">{count('error')}</span> <span className="count warn">{count('warning')}</span>
        </button>
        <button className={`ptab ${tab === 'log' ? 'active' : ''}`} onClick={() => setTab('log')}>
          로그
        </button>
        <span className="spacer" />
        {tab === 'problems' && (
          <label className="info-toggle">
            <input type="checkbox" checked={showInfo} onChange={(e) => setShowInfo(e.target.checked)} /> 정보(Underfull 등) 표시
          </label>
        )}
        {last && (
          <span className="problems-meta">
            {last.kind === 'full' ? '정식' : '빠른'} 컴파일 · {last.engine} · {(last.durationMs / 1000).toFixed(1)}s
          </span>
        )}
      </div>
      {tab === 'problems' ? (
        <div className="problems-list">
          {!last && <div className="empty-hint small">컴파일 결과가 여기에 표시됩니다.</div>}
          {last && shown.length === 0 && <div className="empty-hint small">문제가 없습니다. ✓</div>}
          {shown.map((d, i) => (
            <div
              key={i}
              className={`problem ${d.severity} ${d.file && d.line ? 'clickable' : ''}`}
              onClick={() => d.file && d.line && revealLocation(d.file, d.line)}
              title={d.detail}
            >
              <span className="picon">{ICON[d.severity]}</span>
              <span className="pmsg">{d.message}</span>
              {d.file && (
                <span className="ploc">
                  {d.file}
                  {d.line ? `:${d.line}` : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <pre className="log-view">{last?.logTail ?? ''}</pre>
      )}
    </div>
  )
}
