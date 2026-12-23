import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

test('offline plugin skips existing work, replays a partial import and reports collisions', async () => {
  const scene = [{ id: 'existing', name: 'Authored exception', x: 22, width: 78 }]
  const replies = []
  let fail = true
  const figma = {
    showUI() {},
    ui: { postMessage: (r) => replies.push(r) },
    currentPage: { children: scene, findAll: (fn) => scene.filter(fn), selection: [] },
    createNodeFromSvg() {
      if (fail && scene.length === 2) throw Error('Interrupted')
      const n = { id: String(scene.length), width: 100 }
      scene.push(n)
      return n
    },
  }
  runInNewContext(readFileSync('figma/code.js', 'utf8'), { figma, __html__: '' })
  const bundle = {
    brandId: 'demo',
    items: [
      { id: 'a', sha256: '1' },
      { id: 'b', sha256: '2' },
    ],
  }
  const send = async () => {
    await figma.ui.onmessage({ type: 'import', bundle })
    return replies.pop()
  }
  assert.equal((await send()).error, 'Interrupted')
  fail = false
  const retry = await send()
  assert.equal(retry.result.created.length, 1)
  assert.equal(retry.result.skipped.length, 1)
  assert.equal(scene.length, 3)
  assert.ok(scene[1].x > 100 && scene[2].x > scene[1].x + 100)
  assert.equal((await send()).result.skipped.length, 2)
  bundle.items[0].sha256 = 'changed'
  assert.equal((await send()).result.conflicts.length, 1)
  assert.equal(scene[0].name, 'Authored exception')
  assert.equal(scene.length, 3)
  figma.currentPage.selection = [{ name: 'mixed', fills: [{ type: 'IMAGE' }] }]
  await figma.ui.onmessage({ type: 'export' })
  assert.equal(replies.pop().data.items[0].error, 'Unavailable or raster content')
})
