import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { loadCatalog, readIcon } from '../src/catalog.js'
import { sha } from '../src/svg.js'

test('real local MCP stdio client searches, lists and exports the same verified bytes', async (t) => {
  const root = process.env.SQUIRCLES_TEST_PACK || '.'
  const catalog = loadCatalog(root)
  const client = new Client({ name: 'catalog-client', version: '1.0.0' })
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: ['src/mcp.js', root] }),
  )
  t.after(() => client.close())
  const tools = await client.listTools()
  assert.deepEqual(tools.tools.map((t) => t.name).sort(), ['export_icon', 'get_brand', 'search_icons'])
  assert.ok(tools.tools.every((t) => t.annotations.readOnlyHint))
  const call = (name, args) => client.callTool({ name, arguments: args })
  const match = await call('search_icons', { query: 'https://www.notion.so/docs' })
  assert.equal(match.structuredContent.brands[0].id, 'notion')
  const brandId = 'notion'
  const b = (await call('get_brand', { brandId })).structuredContent.brand
  assert.deepEqual(
    b,
    catalog.brands.find((b) => b.id === brandId),
  )
  const output = (await call('export_icon', { brandId, version: catalog.version })).structuredContent
  assert.equal(output.variant.id, b.preferred)
  assert.equal(sha(output.svg), output.variant.sha256)
  assert.equal(output.svg, readIcon(root, output.variant))
  for (const args of [
    { brandId: 'no-such-brand' },
    { brandId, variantId: 'no-such-variant' },
    { brandId, version: '9.9.9' },
  ]) {
    assert.equal((await call('export_icon', args)).isError, true)
  }
  const ru = (await call('export_icon', { brandId: 'yandexpay', variantId: 'wordmark-ru' }))
    .structuredContent
  assert.equal(ru.variant.locale, 'ru')
})
