import { readFileSync } from 'node:fs'
import { check, loadCatalog, readIcon, search } from './catalog.js'
import { intake } from './intake.js'
import { pack, sync } from './pack.js'
import { designBundle, exportSelection } from './design.js'

async function main([command, a, b, c]) {
  switch (command) {
    case 'check':
      return check(a)
    case 'pack':
      return pack('.')
    case 'sync':
      if (!a || !b || !c) throw Error('Expected ZIP path, trusted SHA-256 and local store directory')
      return sync(readFileSync(a), b, c)
    case 'search':
      return search(loadCatalog('.'), a)
    case 'export': {
      const brand = loadCatalog('.').brands.find((x) => x.id === a)
      const icon = brand?.variants.find((v) => v.id === (b ?? brand.preferred))
      if (!icon) throw Error('Brand or variant not found')
      process.stdout.write(readIcon('.', icon))
      return
    }
    case 'intake': {
      let input
      try {
        const data = readFileSync(0, 'utf8')
        if (data.length > 4096) throw Error()
        input = JSON.parse(data)
      } catch {
        return { schemaVersion: 1, status: 'rejected', domain: '', reason: 'Invalid intake request' }
      }
      return intake('.', input)
    }
    case 'design':
      return designBundle('.', a)
    case 'stage-design':
      return exportSelection('.', a)
    default:
      throw Error('Expected check, pack, sync, search, export, intake, design or stage-design')
  }
}
try {
  const result = await main(process.argv.slice(2))
  if (result !== undefined) console.log(JSON.stringify(result))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
