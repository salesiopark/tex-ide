import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATE_GROUPS } from '../src/shared/latexTemplates'

const all = TEMPLATE_GROUPS.flatMap((g) => g.items)
const body = (id: string): string => all.find((t) => t.id === id)!.body

test('template ids are unique', () => {
  assert.equal(new Set(all.map((t) => t.id)).size, all.length)
})

test('templates convert to Monaco snippet syntax', () => {
  // backslashes doubled (so LaTeX \\ survives), indentation as tabs, $$ -> literal $
  assert.equal(body('align'), '\\\\begin{align}\n\t$1 &= $2 \\\\\\\\\n\t$3 &= $4\n\\\\end{align}\n$0')
  assert.equal(body('inline'), '\\$${1:${TM_SELECTED_TEXT}}\\$$0')
  assert.equal(body('env'), '\\\\begin{${1:env}}\n\t${2:${TM_SELECTED_TEXT}}\n\\\\end{$1}\n$0')
})

test('no template keeps the source-only #{ marker', () => {
  for (const t of all) assert.ok(!t.body.includes('#{'), t.id)
})
