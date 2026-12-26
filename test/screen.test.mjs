import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewStyle, screenStyle, styleOptions } from '../src/screen.ts'

test('only style arguments open the two screen choices', () => {
  for (const text of ['/style', '/styles ', '/open neon', 'use /style neon']) {
    assert.deepEqual(styleOptions(text, 'retro'), [])
  }
  const rows = styleOptions('/style ', 'neon')
  assert.deepEqual(
    rows.map(([cmd]) => previewStyle(cmd)),
    ['retro', 'neon'],
  )
  assert.equal(rows[1][1].includes('•'), true)
  assert.equal(rows[0][1].includes('•'), false)
  assert.deepEqual(styleOptions('/STYLE  N', 'neon'), [rows[1]])
  assert.deepEqual(styleOptions('/style retro ', 'neon'), [rows[0]])
})

test('partial names preview a style but only exact names can be saved', () => {
  for (const name of ['retro', 'neon']) {
    const [[command]] = styleOptions('/style ' + name[0], 'retro')
    assert.equal(previewStyle(command), name)
    assert.equal(screenStyle(name[0]), undefined)
    assert.equal(screenStyle(' ' + name.toUpperCase() + ' '), name)
  }
  assert.equal(screenStyle(null), undefined)
  assert.equal(screenStyle('neon now'), undefined)
  for (const cmd of [undefined, 'style', 'open neon', 'style blue']) {
    assert.equal(previewStyle(cmd), undefined)
  }
})
