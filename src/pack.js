import { readFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync, unzipSync } from 'fflate'
import { loadCatalog, validateCatalog, atomicWrite, readIcon, check, json } from './catalog.js'
import { sha } from './svg.js'
import schema from '../schema/catalog.schema.json' with { type: 'json' }

const nameFor = (version) => 'squircles-' + version
const manifestFor = (catalog) => ({
  schemaVersion: 1,
  version: catalog.version,
  catalogSha256: sha(json(catalog)),
  brands: catalog.brands.length,
  variants: catalog.brands.reduce((sum, b) => sum + b.variants.length, 0),
})

export function pack(root = '.', out = join(root, 'dist')) {
  const catalog = loadCatalog(root)
  check(root)
  const manifest = manifestFor(catalog)
  const files = {
    'catalog.json': Buffer.from(json(catalog)),
    'manifest.json': Buffer.from(json(manifest)),
    'schema/catalog.schema.json': Buffer.from(json(schema)),
  }
  for (const b of catalog.brands)
    for (const v of b.variants) files[v.path] = Buffer.from(readIcon(root, v))
  const zip = zipSync(Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))), {
    level: 9,
    mtime: new Date(2000, 0, 1),
  })
  const hash = sha(zip)
  const name = nameFor(catalog.version) + '.zip'
  const path = join(out, name)
  if (existsSync(path) && sha(readFileSync(path)) !== hash)
    throw Error('Version already built with different content')
  if (!existsSync(path)) atomicWrite(path, zip)
  atomicWrite(path + '.sha256', hash + '  ' + name + '\n')
  const result = { ...manifest, archive: name, sha256: hash, bytes: zip.length }
  atomicWrite(join(out, nameFor(catalog.version) + '.json'), json(result))
  return result
}

function unpack(bytes, expected) {
  if (!/^[0-9a-f]{64}$/.test(expected) || bytes.length > 64000000 || sha(bytes) !== expected)
    throw Error('Archive digest mismatch')
  let total = 0,
    entries = 0
  const names = new Set()
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      total += originalSize
      if (
        ++entries > 20000 ||
        total > 128000000 ||
        originalSize > 10000000 ||
        names.has(name) ||
        !/^(catalog\.json|manifest\.json|schema\/catalog\.schema\.json|icons\/[a-z0-9-]+\/[a-z0-9-]+\.svg)$/.test(
          name,
        )
      )
        throw Error('Unexpected pack entry')
      names.add(name)
      return true
    },
  })
  const catalog = validateCatalog(JSON.parse(Buffer.from(files['catalog.json']).toString('utf8')))
  const match = (name, expected) => {
    if (!files[name] || sha(files[name]) !== sha(expected)) throw Error('Pack metadata mismatch')
  }
  match('catalog.json', json(catalog))
  match('schema/catalog.schema.json', json(schema))
  const manifest = manifestFor(catalog)
  match('manifest.json', json(manifest))
  if (names.size !== manifest.variants + 3) throw Error('Incomplete pack')
  for (const b of catalog.brands)
    for (const v of b.variants) {
      if (!files[v.path] || sha(files[v.path]) !== v.sha256) throw Error('Invalid asset digest')
    }
  return { files, catalog }
}

// Install immutable, checked snapshots. A failure leaves the last pointer intact.
export function sync(bytes, expected, store) {
  const { files, catalog } = unpack(bytes, expected)
  mkdirSync(store, { recursive: true })
  const version = catalog.version
  const path = join(store, version)
  const current = join(store, 'current.json')
  const prior = existsSync(current) ? JSON.parse(readFileSync(current, 'utf8')) : null
  if (prior && prior.version.localeCompare(version, 'en', { numeric: true }) > 0)
    throw Error('Refusing a downgrade')
  const pointer = { version, sha256: expected }
  if (existsSync(path)) {
    if (Object.keys(files).some((key) => sha(readFileSync(join(path, key))) !== sha(files[key])))
      throw Error('Snapshot conflict')
    if (prior?.version === version && prior.sha256 === expected)
      return { status: 'unchanged', ...pointer }
  } else {
    const tmp = mkdtempSync(join(store, '.incoming-'))
    try {
      for (const [key, data] of Object.entries(files)) atomicWrite(join(tmp, key), data)
      check(tmp)
      renameSync(tmp, path)
    } finally {
      if (existsSync(tmp)) rmSync(tmp, { recursive: true })
    }
  }
  atomicWrite(current, json(pointer))
  return { status: 'installed', ...pointer }
}
