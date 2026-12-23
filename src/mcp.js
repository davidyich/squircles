import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { normalize } from './svg.js'
import { loadCatalog, readIcon, search } from './catalog.js'

const root = process.argv[2] || fileURLToPath(new URL('../', import.meta.url))
const catalog = loadCatalog(root)
const server = new McpServer({ name: 'squircles', version: catalog.version })
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,95}$/)
const version = z.string().max(40).optional()
function brand(brandId) {
  const b = catalog.brands.find((x) => x.id === brandId)
  if (!b) throw Error('Brand not found')
  return b
}
function tool(name, description, inputSchema, run) {
  server.registerTool(
    name,
    {
      description,
      inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) => {
      try {
        if (args.version && catalog.version !== args.version) throw Error('Catalog version unavailable')
        const result = { version: catalog.version, ...run(args) }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
      } catch (e) {
        const expected = ['Brand not found', 'Variant not found', 'Catalog version unavailable']
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: expected.includes(e.message) ? e.message : 'Asset unavailable or corrupt',
            },
          ],
        }
      }
    },
  )
}
tool(
  'search_icons',
  'Search names, aliases, domains, URLs and descriptions. Empty query lists brands.',
  {
    query: z.string().max(2048).default(''),
    limit: z.number().int().min(1).max(50).default(20),
    offset: z.number().int().nonnegative().default(0),
    version,
  },
  ({ query, limit, offset }) => {
    const matches = search(catalog, query, catalog.brands.length)
    const brands = matches
      .slice(offset, offset + limit)
      .map(({ id, name, description, domains, preferred }) => ({
        id,
        name,
        description,
        domains,
        preferred,
      }))
    return { total: matches.length, brands }
  },
)
tool(
  'get_brand',
  'List the original and generated variants of a brand.',
  { brandId: id, version },
  ({ brandId }) => ({ brand: brand(brandId) }),
)
tool(
  'export_icon',
  'Return the verified SVG for a variant or the preferred squircle.',
  { brandId: id, variantId: id.optional(), version },
  ({ brandId, variantId }) => {
    const b = brand(brandId)
    const v = b.variants.find((x) => x.id === (variantId ?? b.preferred))
    if (!v) throw Error('Variant not found')
    const svg = readIcon(root, v)
    if (normalize(svg) !== svg) throw Error('Noncanonical asset')
    return { brandId, variant: v, svg }
  },
)
await server.connect(new StdioServerTransport())
