import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRecords } from '../src/main/compile/synctex'

const VIEW = `This is SyncTeX command line utility, version 1.5
SyncTeX result begin
Output:C:\\t\\main.pdf
Page:1
x:133.768356
y:134.764618
h:133.768356
v:134.764618
W:343.711060
H:9.843078
before:
offset:0
middle:
after:
Output:C:\\t\\main.pdf
Page:2
x:10
y:20
h:10
v:20
W:30
H:5
SyncTeX result end
`

const EDIT = `This is SyncTeX command line utility, version 1.5
SyncTeX result begin
Output:main.pdf
Input:C:\\Users\\x\\Temp\\texide\\13d148e3\\main.tex
Line:5
Column:-1
Offset:0
Context:
SyncTeX result end
`

test('parseRecords splits view output into one record per box', () => {
  const r = parseRecords(VIEW)
  assert.equal(r.length, 2)
  assert.equal(r[0].Page, '1')
  assert.equal(r[0].H, '9.843078')
  assert.equal(r[1].Page, '2')
})

test('parseRecords reads edit output', () => {
  const r = parseRecords(EDIT)
  assert.equal(r.length, 1)
  assert.equal(r[0].Input, 'C:\\Users\\x\\Temp\\texide\\13d148e3\\main.tex')
  assert.equal(r[0].Line, '5')
})

test('parseRecords ignores text outside the result block', () => {
  assert.deepEqual(parseRecords('SyncTeX Warning: No tag for x.tex\n'), [])
})
