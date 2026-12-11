import { useState } from 'react'
import type { DocOutline, LabelEntry, LabelKind } from '@shared/ipc'
import { insertText } from '../editor/templates'
import { useWorkspace } from '../store/workspace'

const GROUPS: { kind: LabelKind; name: string }[] = [
  { kind: 'equation', name: '수식' },
  { kind: 'theorem', name: '정리 · 정의' },
  { kind: 'figure', name: '그림' },
  { kind: 'table', name: '표' },
  { kind: 'section', name: '장 · 절' },
  { kind: 'other', name: '기타' }
]

function badge(l: LabelEntry): string {
  const n = l.number ?? '?'
  switch (l.kind) {
    case 'equation':
      return `(${n})`
    case 'theorem':
    case 'figure':
    case 'table':
      return `${l.kindName} ${n}`
    case 'section':
      return `§${n}`
    default:
      return n
  }
}

const refFor = (l: LabelEntry): string => (l.kind === 'equation' ? `\\eqref{${l.key}}` : `\\ref{${l.key}}`)

/** Side-bar view: labelled equations, theorems, figures … with the numbers of the last compile. */
export function LabelsView({ outline }: { outline: DocOutline | null }): React.JSX.Element {
  const reveal = useWorkspace((s) => s.revealLocation)
  const active = useWorkspace((s) => s.active)
  const [filter, setFilter] = useState('')
  const [closed, setClosed] = useState<Set<LabelKind>>(new Set(['other']))
  const q = filter.trim().toLowerCase()
  const labels = (outline?.labels ?? []).filter(
    (l) => !q || l.key.toLowerCase().includes(q) || l.preview.toLowerCase().includes(q) || badge(l).toLowerCase().includes(q)
  )
  const noNumbers = labels.length > 0 && labels.every((l) => l.number === null)

  return (
    <div className="pane side-view">
      <div className="pane-header">참조 번호</div>
      <div className="side-filter">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="이름 · 내용으로 찾기" spellCheck={false} />
      </div>
      <div className="side-body labels-body">
        {!outline && <div className="side-empty">불러오는 중…</div>}
        {outline && !outline.root && <div className="side-empty">루트 파일이 없습니다.</div>}
        {outline?.root && !outline.labels.length && <div className="side-empty">\label 이 붙은 수식 · 정리가 없습니다.</div>}
        {noNumbers && <div className="side-note">번호는 컴파일이 끝나면 보입니다.</div>}
        {GROUPS.map((g) => {
          const items = labels.filter((l) => l.kind === g.kind)
          if (!items.length) return null
          const open = !closed.has(g.kind) || !!q
          return (
            <section key={g.kind} className="label-group">
              <div
                className="label-group-head"
                onClick={() =>
                  setClosed((c) => {
                    const n = new Set(c)
                    if (n.has(g.kind)) n.delete(g.kind)
                    else n.add(g.kind)
                    return n
                  })
                }
              >
                <span className="twisty">{open ? '▾' : '▸'}</span>
                {g.name}
                <span className="count">{items.length}</span>
              </div>
              {open &&
                items.map((l) => (
                  <div
                    key={`${l.file}:${l.line}:${l.key}`}
                    className="label-row"
                    data-key={l.key}
                    title={`${l.file}:${l.line}${l.page ? ` · ${l.page}쪽` : ''}\n클릭: 그 위치로 이동`}
                    onClick={() => reveal(l.file, l.line)}
                  >
                    <span className={`label-num ${l.number ? '' : 'unknown'}`}>{badge(l)}</span>
                    <span className="label-main">
                      <span className="label-key">{l.key}</span>
                      {l.preview && <span className="label-preview">{l.preview}</span>}
                    </span>
                    <button
                      className="label-insert"
                      title={`커서 위치에 ${refFor(l)} 넣기`}
                      disabled={!active}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation()
                        insertText(refFor(l))
                      }}
                    >
                      참조
                    </button>
                  </div>
                ))}
            </section>
          )
        })}
        <div className="side-foot">\label 이 붙은 항목만 보입니다.</div>
      </div>
    </div>
  )
}
