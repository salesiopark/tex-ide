import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parseLatexLog } from '../src/main/latex/logParser.ts'

const fixture = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'error-include.log'), 'utf8')
// Project files are relative paths; anything absolute (MiKTeX install) is a system file.
const mapPath = (raw: string): string | null => (/^[A-Za-z]:[\\/]/.test(raw) ? null : raw.replace(/^\.\//, ''))

test('finds the undefined control sequence in the included file', () => {
  const d = parseLatexLog(fixture, { mapPath })
  const err = d.find((x) => x.severity === 'error')
  assert.ok(err)
  assert.equal(err.file, 'chapters/intro.tex')
  assert.equal(err.line, 3)
  assert.equal(err.message, 'Undefined control sequence.')
  assert.match(err.detail ?? '', /^l\.3 Undefined here: \\foobar/)
})

test('attributes warnings to the file on top of the paren stack', () => {
  const d = parseLatexLog(fixture, { mapPath })
  const ref = d.find((x) => x.message.startsWith('Reference `nolabel'))
  assert.equal(ref?.file, 'chapters/intro.tex')
  assert.equal(ref?.line, 4)
  const cite = d.find((x) => x.message.startsWith('Citation `nokey'))
  assert.equal(cite?.line, 4)
  const over = d.find((x) => x.message.startsWith('Overfull'))
  assert.equal(over?.file, 'chapters/intro.tex')
  assert.equal(over?.line, 5)
  const summary = d.find((x) => x.message.startsWith('There were undefined references'))
  assert.equal(summary?.file, 'main.tex')
})

test('handles "! " errors without file-line-error and package warnings with continuation', () => {
  const log = [
    '(./main.tex',
    '! Missing $ inserted.',
    '<inserted text> ',
    '                $',
    'l.12 a_b',
    '',
    'Package hyperref Warning: Token not allowed in a PDF string (Unicode):',
    '(hyperref)                removing `math shift\' on input line 20.',
    '',
    ')'
  ].join('\n')
  const d = parseLatexLog(log, { mapPath })
  assert.deepEqual(
    d.map((x) => [x.severity, x.file, x.line]),
    [
      ['error', 'main.tex', 12],
      ['warning', 'main.tex', 20]
    ]
  )
  assert.match(d[1].message, /^Package hyperref: Token not allowed .* removing `math shift' on input line 20\.$/)
})

test('missing package error gets a line from the context that follows the help text', () => {
  const log = [
    '(./main.tex',
    "! LaTeX Error: File `doesnotexistxyz.sty' not found.",
    '',
    'Type X to quit or <RETURN> to proceed,',
    'or enter new name. (Default extension: sty)',
    '',
    'Enter file name: ',
    './main.tex:3: Emergency stop.',
    '<read *> ',
    'l.3 \\begin',
    ')'
  ].join('\n')
  const d = parseLatexLog(log, { mapPath })
  assert.equal(d[0].message, "LaTeX Error: File `doesnotexistxyz.sty' not found.")
  assert.equal(d[0].file, 'main.tex')
  assert.equal(d[0].line, 3)
})
