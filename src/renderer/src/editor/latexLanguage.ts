import type * as Monaco from 'monaco-editor'

/** Lightweight Monarch tokenizer for LaTeX (DESIGN.md §8: start with Monarch). */
export const latexLanguage: Monaco.languages.IMonarchLanguage = {
  defaultToken: '',
  tokenPostfix: '.latex',
  sections: [
    'part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'
  ],
  control: [
    'documentclass', 'usepackage', 'input', 'include', 'includeonly', 'bibliography',
    'bibliographystyle', 'newcommand', 'renewcommand', 'providecommand', 'newenvironment',
    'renewenvironment', 'def', 'let', 'RequirePackage', 'addbibresource'
  ],
  tokenizer: {
    root: [
      [/%.*$/, 'comment'],
      [/(\\(?:begin|end))(\s*)(\{)([^}]*)(\})/, ['keyword.env', '', 'delimiter.bracket', 'keyword.env', 'delimiter.bracket']],
      [/\\\[/, { token: 'string.math', next: '@displayMath' }],
      [/\\\(/, { token: 'string.math', next: '@inlineParenMath' }],
      [/\$\$/, { token: 'string.math', next: '@displayDollar' }],
      [/\$/, { token: 'string.math', next: '@inlineMath' }],
      [/\\([a-zA-Z@]+)\*?/, {
        cases: {
          '$1@sections': 'keyword.section',
          '$1@control': 'keyword.control',
          '@default': 'keyword'
        }
      }],
      [/\\./, 'keyword'],
      [/[{}]/, 'delimiter.bracket'],
      [/[[\]]/, 'delimiter.square'],
      [/&/, 'delimiter']
    ],
    inlineMath: [
      [/\\\$/, 'string.math'],
      [/\$/, { token: 'string.math', next: '@pop' }],
      [/%.*$/, 'comment'],
      [/[^$%\\]+/, 'string.math'],
      [/\\[a-zA-Z@]+|\\./, 'string.math']
    ],
    displayDollar: [
      [/\$\$/, { token: 'string.math', next: '@pop' }],
      [/%.*$/, 'comment'],
      [/[^$%\\]+|\\[a-zA-Z@]+|\\.|\$/, 'string.math']
    ],
    displayMath: [
      [/\\\]/, { token: 'string.math', next: '@pop' }],
      [/%.*$/, 'comment'],
      [/[^\\%]+|\\[a-zA-Z@]+|\\./, 'string.math']
    ],
    inlineParenMath: [
      [/\\\)/, { token: 'string.math', next: '@pop' }],
      [/%.*$/, 'comment'],
      [/[^\\%]+|\\[a-zA-Z@]+|\\./, 'string.math']
    ]
  }
}

export const latexConfiguration: Monaco.languages.LanguageConfiguration = {
  comments: { lineComment: '%' },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['(', ')']
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '$', close: '$', notIn: ['comment'] }
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '$', close: '$' }
  ],
  wordPattern: /\\?[a-zA-Z@]+/
}
