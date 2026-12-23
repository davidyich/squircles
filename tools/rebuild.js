// Match approved design variants by exact bytes. No name-based publication.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadCatalog, stage, readIcon } from '../src/catalog.js'
import { compose, sha } from '../src/svg.js'

const privateDir = process.argv[2] || '.private'
const catalog = loadCatalog()
const inventory = JSON.parse(readFileSync(join(privateDir, 'inventory.json'), 'utf8'))
const byHash = new Map()
for (const { index, reason } of inventory) {
  if (reason) continue
  if (!Number.isSafeInteger(index)) throw Error('Invalid inventory')
  const svg = readFileSync(join(privateDir, 'exports', index + '.svg'), 'utf8')
  byHash.set(sha(svg), svg)
}
const files = new Map()
for (const b of catalog.brands) {
  for (const v of b.variants) {
    if (v.source.type === 'generated') continue
    const svg = v.source.type === 'design' ? byHash.get(v.sha256) : readIcon('.', v)
    if (!svg) throw Error('Source changed or missing for ' + v.path)
    files.set(v, svg)
  }
  for (const v of b.variants.filter((v) => v.source.type === 'generated')) {
    const source = b.variants.find((s) => s.id === v.source.from)
    files.set(v, compose(files.get(source)))
  }
}
for (const [v, svg] of files) if (sha(svg) !== v.sha256) throw Error('Unexpected drift for ' + v.path)
stage('.', files)
console.log('Matched ' + files.size + ' approved variants.')
