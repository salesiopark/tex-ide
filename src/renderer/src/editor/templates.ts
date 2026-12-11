// Inserts LaTeX templates (src/shared/latexTemplates.ts) into the active Monaco editor.
import type { LatexTemplate } from '@shared/latexTemplates'
import type { monaco } from './monaco'

let editor: monaco.editor.IStandaloneCodeEditor | null = null

export function registerTemplateEditor(e: monaco.editor.IStandaloneCodeEditor | null): void {
  editor = e
}

interface SnippetController extends monaco.editor.IEditorContribution {
  insert(template: string): void
}

/** Inserts plain text at the cursor (replacing the selection), as one undo step. */
export function insertText(text: string): boolean {
  if (!editor || !editor.getModel()) return false
  const sel = editor.getSelection()
  if (!sel) return false
  editor.focus()
  editor.pushUndoStop()
  editor.executeEdits('texide.insert', [{ range: sel, text, forceMoveMarkers: true }])
  editor.pushUndoStop()
  return true
}

/** Inserts a template at the cursor (wrapping the selection where the template allows). */
export function insertTemplate(tpl: LatexTemplate): boolean {
  if (!editor || !editor.getModel()) return false
  editor.focus()
  const ctrl = editor.getContribution<SnippetController>('snippetController2')
  if (!ctrl) return false
  ctrl.insert(tpl.body)
  return true
}
