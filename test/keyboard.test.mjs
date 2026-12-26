import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ideaAction, listIndex, terminalTab, viewAction } from '../src/keyboard.ts'

test('idea arrows wrap and leave project navigation and Enter alone', () => {
  assert.equal(ideaAction({ key: 'ArrowLeft' }, 0, 3), 2)
  assert.equal(ideaAction({ key: 'ArrowRight' }, 2, 3), 0)
  assert.equal(ideaAction({ key: 'ArrowRight' }, 0, 3), 1)
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', '/']) {
    assert.equal(ideaAction({ key }, 0, 3), undefined)
  }
})

test('Tab stays in the prompt while loading, running a command, or holding the key', () => {
  const loading = { busy: false, menu: false, ideas: false, model: false }
  assert.equal(terminalTab(loading), 'stay')
  assert.equal(terminalTab({ ...loading, busy: true, model: true }), 'stay')
  assert.equal(terminalTab({ ...loading, busy: true, ideas: true }), 'stay')
})

test('Tab completes a command before entering 3D or using an idea', () => {
  const ready = { busy: false, menu: false, ideas: false, model: true }
  assert.equal(terminalTab(ready), 'view')
  assert.equal(terminalTab({ ...ready, menu: true }), 'complete')
  assert.equal(terminalTab({ ...ready, ideas: true, model: false }), 'use')
  assert.equal(terminalTab({ ...ready, ideas: true, menu: true }), 'complete')
})

test('arrows wrap in project and command lists, page jumps stay in bounds', () => {
  assert.equal(listIndex('ArrowUp', 0, 51, 10), 50)
  assert.equal(listIndex('ArrowDown', 50, 51, 10), 0)
  assert.equal(listIndex('PageDown', 4, 51, 10), 14)
  assert.equal(listIndex('PageDown', 48, 51, 10), 50)
  assert.equal(listIndex('PageUp', 2, 51, 10), 0)
  assert.equal(listIndex('Home', 50, 51, 10), 0)
  assert.equal(listIndex('End', 0, 51, 10), 50)
  assert.equal(listIndex('ArrowUp', 0, 0, 10), undefined)
  assert.equal(listIndex('/', 0, 10, 4), undefined)
})

test('in 3D, arrows orbit, Shift pans and both zoom keys work on US and European layouts', () => {
  for (const [key, x, y] of [
    ['ArrowUp', 0, -1],
    ['ArrowRight', 1, 0],
    ['ArrowDown', 0, 1],
    ['ArrowLeft', -1, 0],
  ]) {
    assert.deepEqual(viewAction({ key }), { type: 'orbit', x, y })
    assert.deepEqual(viewAction({ key, shiftKey: true }), { type: 'pan', x, y })
  }
  for (const key of ['=', '+']) assert.deepEqual(viewAction({ key }), { type: 'zoom', amount: 1 })
  assert.deepEqual(viewAction({ key: '-' }), { type: 'zoom', amount: -1 })
  assert.ok(viewAction({ key: 'ArrowRight', repeat: true }).x > 0)
})

test('held keys never toggle spin or edges repeatedly', () => {
  for (const [key, type] of [
    [' ', 'spin'],
    ['E', 'edges'],
    ['f', 'fit'],
  ]) {
    assert.deepEqual(viewAction({ key }), { type })
    assert.equal(viewAction({ key, repeat: true }), undefined)
  }
  assert.equal(viewAction({ key: 'Enter' }), undefined)
})
