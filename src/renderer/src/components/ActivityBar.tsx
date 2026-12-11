import type { SideView } from '../store/view'

const ICONS: Record<SideView, React.JSX.Element> = {
  files: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z" />
      <path d="M13.5 3v5.5H19" />
    </svg>
  ),
  outline: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 5h12M8 10h12M8 15h12M12 20h8" />
      <circle cx="4.5" cy="10" r="0.6" />
      <circle cx="4.5" cy="15" r="0.6" />
    </svg>
  ),
  labels: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4c-2.5 3-2.5 13 0 16M17 4c2.5 3 2.5 13 0 16" />
      <path d="M10.5 9 13 7.5V17M10.5 17h5" />
    </svg>
  ),
  templates: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 4c-2 0-3 1-3 3v2.5c0 1-.8 2-2 2.5 1.2.5 2 1.5 2 2.5V17c0 2 1 3 3 3" />
      <path d="M15 4c2 0 3 1 3 3v2.5c0 1 .8 2 2 2.5-1.2.5-2 1.5-2 2.5V17c0 2-1 3-3 3" />
      <path d="M10 12h4" />
    </svg>
  )
}

const ITEMS: { view: SideView; title: string }[] = [
  { view: 'files', title: '파일' },
  { view: 'outline', title: '구조 (장 · 절)' },
  { view: 'labels', title: '참조 번호 (수식 · 정리 · 그림 · 표)' },
  { view: 'templates', title: '템플릿' }
]

/** VS Code-style strip on the far left: picks the side-bar view; the active one toggles it. */
export function ActivityBar(props: { view: SideView; open: boolean; onSelect(v: SideView): void }): React.JSX.Element {
  return (
    <nav className="activity-bar" aria-label="사이드바 보기">
      {ITEMS.map((it) => (
        <button
          key={it.view}
          className={`activity-btn ${props.open && props.view === it.view ? 'active' : ''}`}
          title={it.title}
          aria-label={it.title}
          aria-pressed={props.open && props.view === it.view}
          data-view={it.view}
          onClick={() => props.onSelect(it.view)}
        >
          {ICONS[it.view]}
        </button>
      ))}
    </nav>
  )
}
