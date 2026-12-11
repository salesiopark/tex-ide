import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fastCommand, fullCommand, resolveEngine } from '../src/main/compile/engine.ts'
import { mapLogPath } from '../src/main/compile/service.ts'

test('resolveEngine: explicit setting wins', () => {
  assert.equal(resolveEngine('lualatex', '\\usepackage{fontspec}'), 'lualatex')
})

test('resolveEngine: magic program comment', () => {
  assert.equal(resolveEngine('auto', '% !TEX program = xelatex\n\\documentclass{article}'), 'xelatex')
})

test('resolveEngine: fontspec / xeCJK in preamble -> xelatex, commented out ignored', () => {
  assert.equal(resolveEngine('auto', '\\documentclass{article}\n\\usepackage{fontspec}\n\\begin{document}x\\end{document}'), 'xelatex')
  assert.equal(resolveEngine('auto', '\\documentclass{article}\n% \\usepackage{xeCJK}\n\\begin{document}\\end{document}'), 'pdflatex')
  assert.equal(resolveEngine('auto', '\\documentclass{article}\n\\usepackage{kotex}\n\\begin{document}\\end{document}'), 'pdflatex')
})

test('commands: fast disables the MiKTeX installer; full runs latexmk -norc', () => {
  const fast = fastCommand('xelatex', 'main.tex')
  assert.equal(fast.cmd, 'xelatex')
  assert.ok(fast.args.includes('--disable-installer') && fast.args.includes('--max-print-line=10000'))
  const full = fullCommand('pdflatex', 'main.tex')
  assert.equal(full.cmd, 'latexmk')
  assert.deepEqual(full.args.slice(0, 2), ['-norc', '-pdf'])
  assert.match(full.args[2], /^-pdflatex=pdflatex .*--max-print-line=10000 %O %S$/)
})

test('mapLogPath maps mirror files to project paths and drops system files', () => {
  const mirror = path.join('C:', 'tmp', 'texide', 'abcd1234')
  const cwd = path.join(mirror, 'paper')
  assert.equal(mapLogPath('./chapters/a.tex', cwd, mirror), 'paper/chapters/a.tex')
  assert.equal(mapLogPath(path.join(mirror, 'paper', 'main.tex'), cwd, mirror), 'paper/main.tex')
  assert.equal(mapLogPath('C:\\Program Files\\MiKTeX\\tex\\latex\\base\\article.cls', cwd, mirror), null)
})

test('beginDocumentLine finds the first uncommented \\begin{document}', async () => {
  const { beginDocumentLine } = await import('../src/main/compile/service')
  assert.equal(beginDocumentLine('\\documentclass{article}\n% \\begin{document}\n\\begin{document}\nx\n'), 3)
  assert.equal(beginDocumentLine('\\documentclass{article}\n'), null)
})
