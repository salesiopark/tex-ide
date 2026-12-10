// Local Monaco setup (no CDN): worker wiring + LaTeX language (Monarch).
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import { latexLanguage, latexConfiguration } from './latexLanguage'

self.MonacoEnvironment = {
  getWorker: () => new EditorWorker()
}

monaco.languages.register({ id: 'latex', extensions: ['.tex', '.sty', '.cls', '.ltx', '.dtx'], aliases: ['LaTeX'] })
monaco.languages.setMonarchTokensProvider('latex', latexLanguage)
monaco.languages.setLanguageConfiguration('latex', latexConfiguration)

monaco.languages.register({ id: 'bibtex', extensions: ['.bib'], aliases: ['BibTeX'] })
monaco.languages.setMonarchTokensProvider('bibtex', {
  tokenizer: {
    root: [
      [/@\w+/, 'keyword'],
      [/^\s*\w[\w-]*(?=\s*=)/, 'attribute.name'],
      [/%.*$/, 'comment'],
      [/"[^"]*"/, 'string'],
      [/[{}]/, 'delimiter.bracket']
    ]
  }
})

monaco.editor.defineTheme('texide-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'keyword.control', foreground: 'C586C0' },
    { token: 'keyword.env', foreground: '4EC9B0' },
    { token: 'keyword.section', foreground: 'DCDCAA', fontStyle: 'bold' },
    { token: 'keyword', foreground: '569CD6' },
    { token: 'string.math', foreground: 'CE9178' },
    { token: 'comment', foreground: '6A9955', fontStyle: 'italic' },
    { token: 'delimiter.bracket', foreground: 'D4D4D4' }
  ],
  colors: {}
})

export function languageForPath(path: string): string {
  const lower = path.toLowerCase()
  if (/\.(tex|sty|cls|ltx|dtx)$/.test(lower)) return 'latex'
  if (lower.endsWith('.bib')) return 'bibtex'
  if (lower.endsWith('.md')) return 'markdown'
  // Note: JSON/CSS/HTML/TS language services need their own workers; keep them plain for now.
  return 'plaintext'
}

export { monaco }
