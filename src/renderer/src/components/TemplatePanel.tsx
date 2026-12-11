import { TEMPLATE_GROUPS } from '@shared/latexTemplates'
import { insertTemplate } from '../editor/templates'
import { useWorkspace } from '../store/workspace'

/** Side-bar view: one button per LaTeX template, inserted at the editor cursor. */
export function TemplatePanel(): React.JSX.Element {
  const active = useWorkspace((s) => s.active)
  return (
    <div className="pane side-view">
      <div className="pane-header">템플릿</div>
      <div className="side-body template-panel" role="toolbar" aria-label="LaTeX 템플릿">
        {!active && <div className="side-empty">파일을 열면 커서 위치에 넣을 수 있습니다.</div>}
        {TEMPLATE_GROUPS.map((g) => (
          <section key={g.name} className="tpl-section">
            <div className="tpl-group">{g.name}</div>
            <div className="tpl-grid">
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
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
