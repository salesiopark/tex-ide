import { Fragment } from 'react'
import { TEMPLATE_GROUPS } from '@shared/latexTemplates'
import { insertTemplate } from '../editor/templates'
import { useWorkspace } from '../store/workspace'

/** Second toolbar row: one button per LaTeX template, inserted at the editor cursor. */
export function TemplateBar(): React.JSX.Element {
  const active = useWorkspace((s) => s.active)
  return (
    <div className="template-bar" role="toolbar" aria-label="LaTeX 템플릿">
      {TEMPLATE_GROUPS.map((g, i) => (
        <Fragment key={g.name}>
          {i > 0 && <span className="sep" />}
          <span className="tpl-group">{g.name}</span>
          {g.items.map((item) => (
            <button
              key={item.id}
              className="tpl-btn"
              title={item.title}
              disabled={!active}
              // Keep the editor's focus and selection while clicking.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertTemplate(item)}
            >
              {item.label}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  )
}
