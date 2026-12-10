import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isRootCandidate, parseMagicRoot, pickDefaultRoot, stripComments } from '../src/main/latex/root.ts'

test('stripComments keeps escaped percent', () => {
  assert.equal(stripComments('50\\% done % note'), '50\\% done ')
})

test('isRootCandidate ignores commented documentclass', () => {
  assert.equal(isRootCandidate('% \\documentclass{article}\n\\section{x}'), false)
  assert.equal(isRootCandidate('\\documentclass[11pt]{article}'), true)
})

test('parseMagicRoot reads TeX root comment', () => {
  assert.equal(parseMagicRoot('% !TEX root = ../main.tex\n\\section{a}'), '../main.tex')
  assert.equal(parseMagicRoot('%!TeX root=main.tex'), 'main.tex')
  assert.equal(parseMagicRoot('\\section{a}'), null)
})

test('pickDefaultRoot prefers top-level main.tex', () => {
  assert.equal(pickDefaultRoot(['b/main.tex', 'paper.tex', 'main.tex']), 'main.tex')
  assert.equal(pickDefaultRoot(['sub/x.tex', 'paper.tex']), 'paper.tex')
  assert.equal(pickDefaultRoot([]), null)
})
