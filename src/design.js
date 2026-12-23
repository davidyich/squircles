import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, normalize, measure } from './svg.js'
import { loadCatalog, readIcon, atomicWrite, json } from './catalog.js'

// Only newly accepted additions travel back to the design file. The existing
// manually arranged collection has no update or delete operation.
export function designBundle(root, brandId) {
  const b = loadCatalog(root).brands.find((x) => x.id === brandId)
  if (
    !b ||
    !b.variants.some((v) => v.source.type === 'web') ||
    b.variants.some((v) => v.source.type === 'design')
  )
    throw Error('Expected a new, accepted brand')
  return {
    schemaVersion: 1,
    brandId,
    items: b.variants.map((v) => ({ id: v.id, sha256: v.sha256, svg: readIcon(root, v) })),
  }
}

export function exportSelection(root, path) {
  const catalog = loadCatalog(root)
  const doc = JSON.parse(readFileSync(path, 'utf8'))
  if (
    doc.schemaVersion !== 1 ||
    !Array.isArray(doc.items) ||
    !doc.items.length ||
    doc.items.length > 100
  )
    throw Error('Invalid selection')
  return doc.items.map((item) => {
    try {
      if (item.error) throw Error('Incomplete export')
      const svg = normalize(item.svg)
      measure(svg)
      const hash = sha(svg)
      const match = catalog.brands.find((b) => b.variants.some((v) => v.sha256 === hash))
      if (match) return { status: 'unchanged', brandId: match.id, sha256: hash }
      atomicWrite(join(root, '.private', 'design', hash + '.svg'), svg)
      return { status: item.name?.startsWith('Squircles / ') ? 'conflict' : 'pending', sha256: hash }
    } catch {
      return { status: 'rejected' }
    }
  })
}
