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

/** Inserts a template at the cursor (wrapping the selection where the template allows). */
export function insertTemplate(tpl: LatexTemplate): boolean {
  if (!editor || !editor.getModel()) return false
  editor.focus()
  const ctrl = editor.getContribution<SnippetController>('snippetController2')
  if (!ctrl) return false
  ctrl.insert(tpl.body)
  return true
}
