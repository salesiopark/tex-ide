import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildOutline, parseAux, readAuxLabels, scanTex } from '../src/main/latex/outline'

const reader = (files: Record<string, string>) => async (rel: string): Promise<string | null> => files[rel] ?? null

test('scanTex: starred, [short] titles, nested braces, comments and \\%', () => {
  const ev = scanTex(
    [
      '\\section[짧은]{긴 \\textbf{굵은} 제목 $x^{2}$}', // 1
      '% \\section{주석 처리됨}', // 2
      '50\\% 할인 \\subsection*{별표}', // 3
      '\\begin{verbatim}', // 4
      '\\section{verbatim 안}', // 5
      '\\end{verbatim}', // 6
      '\\subsection{', // 7
      '  여러 줄}' // 8
    ].join('\n')
  )
  const secs = ev.filter((e) => e.type === 'section')
  assert.deepEqual(
    secs.map((e) => e.type === 'section' && [e.title, e.line, e.starred]),
    [
      ['긴 굵은 제목 $x^{2}$', 1, false],
      ['별표', 3, true],
      ['여러 줄', 7, false]
    ]
  )
})

test('buildOutline follows \\input/\\include relative to the root, numbers sections, skips cycles', async () => {
  const files = {
    'main.tex': [
      '\\documentclass{article}', // 1
      '\\begin{document}', // 2
      '\\section{서론}', // 3
      '\\input{chapters/a}', // 4
      '\\include{chapters/b.tex}', // 5
      '\\input{missing}', // 6
      '\\appendix', // 7
      '\\section{부록}', // 8
      '\\end{document}' // 9
    ].join('\n'),
    'chapters/a.tex': '\\subsection{배경}\n\\input{main}\n\\subsection*{번호 없음}',
    'chapters/b.tex': '% !TEX root = ../main.tex\n\\section{본론}\n\\subsection{세부}'
  }
  const o = await buildOutline('main.tex', reader(files))
  assert.deepEqual(
    o.sections.map((s) => [s.number, s.title, s.file, s.line]),
    [
      ['1', '서론', 'main.tex', 3],
      ['1.1', '배경', 'chapters/a.tex', 1],
      [null, '번호 없음', 'chapters/a.tex', 3],
      ['2', '본론', 'chapters/b.tex', 2],
      ['2.1', '세부', 'chapters/b.tex', 3],
      ['A', '부록', 'main.tex', 8]
    ]
  )
  assert.deepEqual(o.files, ['main.tex', 'chapters/a.tex', 'chapters/b.tex'])
})

test('buildOutline: chapters number sections as chapter.section', async () => {
  const o = await buildOutline('book.tex', reader({ 'book.tex': '\\chapter{하나}\n\\section{가}\n\\chapter{둘}\n\\section{나}\n\\subsubsection{깊음}' }))
  assert.deepEqual(o.sections.map((s) => s.number), ['1', '1.1', '2', '2.1', null])
})

test('labels: kinds from the enclosing environment, theorem names, previews, aux numbers', async () => {
  const src = [
    '\\newtheorem{thm}{정리}[section]', // 1
    '\\newtheorem{lem}[thm]{보조정리}', // 2
    '\\section{결과}\\label{sec:res}', // 3
    '\\begin{equation}', // 4
    '  E = mc^2 \\label{eq:e}', // 5
    '\\end{equation}', // 6
    '\\begin{align}', // 7
    '  a &= b \\\\', // 8
    '  c &= d \\label{eq:c}', // 9
    '\\end{align}', // 10
    '\\begin{thm}[피타고라스]\\label{thm:p}', // 11
    '  a^2+b^2=c^2', // 12
    '\\end{thm}', // 13
    '\\begin{lem}\\label{lem:x} 작은 사실 \\end{lem}', // 14
    '\\begin{figure}\\centering\\caption{그림 \\emph{설명}}\\label{fig:a}\\end{figure}', // 15
    '\\begin{enumerate}\\item 항목\\label{it:1}\\end{enumerate}' // 16
  ].join('\n')
  const numbers = new Map([
    ['eq:e', { number: '1', page: '1' }],
    ['thm:p', { number: '1.1', page: '2' }]
  ])
  const o = await buildOutline('m.tex', reader({ 'm.tex': src }), numbers)
  assert.deepEqual(
    o.labels.map((l) => [l.key, l.kind, l.kindName, l.preview, l.number, l.line]),
    [
      ['sec:res', 'section', '절', '결과', null, 3],
      ['eq:e', 'equation', '수식', 'E = mc^2', '1', 5],
      ['eq:c', 'equation', '수식', 'c = d', null, 9],
      ['thm:p', 'theorem', '정리', '피타고라스', '1.1', 11],
      ['lem:x', 'theorem', '보조정리', '작은 사실', null, 14],
      ['fig:a', 'figure', '그림', '그림 설명', null, 15],
      ['it:1', 'other', '기타', '항목', null, 16]
    ]
  )
})

test('parseAux: plain and hyperref forms, @cref skipped, \\@input collected', () => {
  const aux = [
    '\\relax',
    '\\newlabel{eq:a}{{1}{1}}',
    '\\newlabel{eq:b}{{2.3}{4}{Title}{equation.2.3}{}}',
    '\\newlabel{thm:x}{{\\relax 1.2}{5}}',
    '\\newlabel{eq:b@cref}{{[equation][3][2]2.3}{[1][4][]4}}',
    '\\@input{chapters/b.aux}'
  ].join('\n')
  const { labels, inputs } = parseAux(aux)
  assert.deepEqual([...labels.entries()], [
    ['eq:a', { number: '1', page: '1' }],
    ['eq:b', { number: '2.3', page: '4' }],
    ['thm:x', { number: '1.2', page: '5' }]
  ])
  assert.deepEqual(inputs, ['chapters/b.aux'])
})

test('readAuxLabels follows \\@input files', async () => {
  const path = await import('node:path')
  const dir = path.resolve('/build')
  const files: Record<string, string> = {
    [path.join(dir, 'main.aux')]: '\\@input{ch/b.aux}\n\\newlabel{a}{{1}{1}}',
    [path.join(dir, 'ch/b.aux')]: '\\newlabel{b}{{2}{3}}'
  }
  const m = await readAuxLabels(async (abs) => files[abs] ?? null, path.join(dir, 'main.aux'))
  assert.deepEqual([...m.keys()].sort(), ['a', 'b'])
})
