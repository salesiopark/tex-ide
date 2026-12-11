import { useState } from 'react'
import type { DocOutline, SectionEntry } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

interface Node {
  s: SectionEntry
  key: string
  children: Node[]
}

function toTree(sections: SectionEntry[]): Node[] {
  const roots: Node[] = []
  const stack: Node[] = []
  sections.forEach((s, i) => {
    const node: Node = { s, key: `${i}:${s.level}:${s.title}`, children: [] }
    while (stack.length && stack[stack.length - 1].s.level >= s.level) stack.pop()
    ;(stack.length ? stack[stack.length - 1].children : roots).push(node)
    stack.push(node)
  })
  return roots
}

/** Side-bar view: chapters and sections of the whole document; click to jump. */
export function OutlineView({ outline }: { outline: DocOutline | null }): React.JSX.Element {
  const reveal = useWorkspace((s) => s.revealLocation)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const toggle = (key: string): void =>
    setClosed((c) => {
      const n = new Set(c)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })

  const render = (nodes: Node[], depth: number): React.JSX.Element[] =>
    nodes.map((n) => {
      const open = !closed.has(n.key)
      return (
        <div key={n.key}>
          <div
            className={`outline-row lvl${Math.max(0, n.s.level)}`}
            style={{ paddingLeft: 6 + depth * 14 }}
            title={`${n.s.file}:${n.s.line}`}
            onClick={() => reveal(n.s.file, n.s.line)}
          >
            <span
              className="twisty"
              onClick={(e) => {
                if (!n.children.length) return
                e.stopPropagation()
                toggle(n.key)
              }}
            >
              {n.children.length ? (open ? '▾' : '▸') : ''}
            </span>
            {n.s.number && <span className="outline-num">{n.s.number}</span>}
            <span className="outline-title">{n.s.title}</span>
          </div>
          {open && render(n.children, depth + 1)}
        </div>
      )
    })

  let body: React.ReactNode
  if (!outline) body = <div className="side-empty">불러오는 중…</div>
  else if (!outline.root) body = <div className="side-empty">루트 파일(\documentclass 가 있는 .tex)이 없습니다.</div>
  else if (!outline.sections.length) body = <div className="side-empty">장 · 절(\chapter, \section …)이 없습니다.</div>
  else body = render(toTree(outline.sections), 0)

  return (
    <div className="pane side-view">
      <div className="pane-header" title={outline?.files.join('\n')}>
        구조{outline?.root && <span className="side-sub">{outline.root}</span>}
      </div>
      <div className="side-body outline-body">{body}</div>
    </div>
  )
}
