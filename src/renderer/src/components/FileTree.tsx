import { useState } from 'react'
import type { FileNode } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

function Node({ node, depth }: { node: FileNode; depth: number }): React.JSX.Element {
  const [open, setOpen] = useState(depth < 1)
  const { active, openTab, project } = useWorkspace()
  const pad = { paddingLeft: 8 + depth * 14 }
  if (node.kind === 'dir') {
    return (
      <>
        <div className="tree-row dir" style={pad} onClick={() => setOpen(!open)}>
          <span className="twisty">{open ? '▾' : '▸'}</span>
          {node.name}
        </div>
        {open && node.children?.map((c) => <Node key={c.path} node={c} depth={depth + 1} />)}
      </>
    )
  }
  const isRoot = project?.rootFile === node.path
  return (
    <div
      className={`tree-row file ${active === node.path ? 'active' : ''}`}
      style={pad}
      onClick={() => openTab(node.path)}
      title={node.path}
    >
      <span className="twisty" />
      {node.name}
      {isRoot && <span className="root-badge" title="컴파일 루트 파일">root</span>}
    </div>
  )
}

export function FileTree(): React.JSX.Element {
  const project = useWorkspace((s) => s.project)
  return (
    <div className="pane tree-pane">
      <div className="pane-header">{project ? project.name : '파일'}</div>
      <div className="tree-body">
        {project ? (
          project.tree.map((n) => <Node key={n.path} node={n} depth={0} />)
        ) : (
          <div className="empty-hint">툴바에서 [폴더 열기]를 누르세요.</div>
        )}
      </div>
    </div>
  )
}
