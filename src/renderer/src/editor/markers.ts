// Show compile diagnostics as Monaco markers in open models.
import type { Diagnostic } from '@shared/ipc'
import { monaco } from './monaco'
import { useCompile } from '../store/compile'

const OWNER = 'latex'

function toMarker(d: Diagnostic, model: monaco.editor.ITextModel): monaco.editor.IMarkerData {
  const line = Math.min(Math.max(d.line ?? 1, 1), model.getLineCount())
  return {
    severity:
      d.severity === 'error' ? monaco.MarkerSeverity.Error : d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
    message: d.detail ? `${d.message}\n${d.detail}` : d.message,
    startLineNumber: line,
    startColumn: model.getLineFirstNonWhitespaceColumn(line) || 1,
    endLineNumber: line,
    endColumn: model.getLineMaxColumn(line),
    source: 'LaTeX'
  }
}

export function applyMarkers(path: string, model: monaco.editor.ITextModel): void {
  const diags = useCompile.getState().diagnostics.filter((d) => d.file === path && d.line !== null)
  monaco.editor.setModelMarkers(model, OWNER, diags.map((d) => toMarker(d, model)))
}

function applyAll(): void {
  for (const model of monaco.editor.getModels()) {
    if (model.uri.scheme === 'texide') applyMarkers(model.uri.path.slice(1), model)
  }
}

useCompile.subscribe((s, prev) => {
  if (s.diagnostics !== prev.diagnostics) applyAll()
})
