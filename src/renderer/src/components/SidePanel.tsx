import { useEffect, useState } from 'react'
import type { DocOutline } from '@shared/ipc'
import { useView } from '../store/view'
import { useWorkspace } from '../store/workspace'
import { FileTree } from './FileTree'
import { OutlineView } from './OutlineView'
import { LabelsView } from './LabelsView'
import { TemplatePanel } from './TemplatePanel'

/** The side bar: all views stay mounted (tree state survives switching); only one is shown. */
export function SidePanel(): React.JSX.Element {
  const view = useView((s) => s.sideView)
  const collapsed = useView((s) => s.sideCollapsed)
  const project = useWorkspace((s) => s.project)
  const active = useWorkspace((s) => s.active)
  const [outline, setOutline] = useState<DocOutline | null>(null)
  const [tick, setTick] = useState(0)
  const wantsOutline = !collapsed && (view === 'outline' || view === 'labels')

  useEffect(() => window.texide.onOutlineDirty(() => setTick((t) => t + 1)), [])
  useEffect(() => {
    if (!wantsOutline) return
    let cancelled = false
    void window.texide.getOutline().then(
      (o) => !cancelled && setOutline(o),
      () => !cancelled && setOutline({ root: null, files: [], sections: [], labels: [] })
    )
    return () => {
      cancelled = true
    }
  }, [wantsOutline, tick, project, active])

  return (
    <div className="side-panel" data-view={view}>
      <div className="side-slot" hidden={view !== 'files'}>
        <FileTree />
      </div>
      <div className="side-slot" hidden={view !== 'outline'}>
        <OutlineView outline={outline} />
      </div>
      <div className="side-slot" hidden={view !== 'labels'}>
        <LabelsView outline={outline} />
      </div>
      <div className="side-slot" hidden={view !== 'templates'}>
        <TemplatePanel />
      </div>
    </div>
  )
}
