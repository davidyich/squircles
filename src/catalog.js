import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  lstatSync,
  existsSync,
  realpathSync,
} from 'node:fs'
import { join, dirname, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { domainToASCII } from 'node:url'
import { isIP } from 'node:net'
import { parse as parseHost } from 'tldts'
import Ajv from 'ajv'
import schema from '../schema/catalog.schema.json' with { type: 'json' }
import { compose, measure, normalize, parseXml, sha } from './svg.js'

const validate = new Ajv().compile(schema)
export const json = (obj) => JSON.stringify(obj, null, 2) + '\n'
export const compare = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function domainOf(value) {
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\s\\\u0000-\u001f]/u.test(value))
    throw Error('Invalid domain')
  const u = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
  const host = domainToASCII(u.hostname)
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '')
  const suffix = parseHost(host, { allowPrivateDomains: true })
  if (
    u.username ||
    u.password ||
    u.port ||
    isIP(host) ||
    host.length > 253 ||
    !/^[a-z0-9.-]+$/.test(host) ||
    !host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
    !suffix.domain ||
    !(suffix.isPrivate || suffix.isIcann) ||
    /(?:^|\.)(?:localhost|local|internal|lan|test|invalid|example|onion|home|arpa|localdomain)$/.test(
      host,
    )
  )
    throw Error('Invalid domain')
  return host
}
export const fileFor = (brand, id) => 'icons/' + brand + '/' + id + '.svg'
function privateText(value) {
  return /@|:\/\/|[\\/]|[\u0000-\u001f\u007f]|\b(?:filekey|node-id|localhost|private.key|authorization|bearer|sk-[\w-]{12,})\b|\b(?:password|token|secret)\s*[:=]/i.test(
    value,
  )
}

export function validateCatalog(catalog) {
  if (!validate(catalog)) throw Error('Invalid catalog schema ' + validate.errors[0].instancePath)
  const brandIds = new Set(),
    hosts = new Set()
  for (const b of catalog.brands) {
    if (brandIds.has(b.id)) throw Error('Duplicate brand')
    brandIds.add(b.id)
    if ([b.name, ...b.aliases, b.description].some(privateText))
      throw Error('Non-public metadata on ' + b.id)
    for (const host of b.domains) {
      if (domainOf(host) !== host || hosts.has(host)) throw Error('Invalid or ambiguous domain ' + b.id)
      hosts.add(host)
    }
    const ids = new Set(),
      digests = new Set()
    if (!b.variants.some((v) => v.id === b.preferred && v.kind === 'squircle'))
      throw Error('Missing preferred squircle')
    for (const v of b.variants) {
      if (ids.has(v.id) || digests.has(v.sha256)) throw Error('Duplicate variant on ' + b.id)
      ids.add(v.id)
      digests.add(v.sha256)
      if (v.path !== fileFor(b.id, v.id)) throw Error('Invalid icon path')
      if (v.source.type === 'web' && !b.domains.includes(v.source.domain))
        throw Error('Invalid source domain')
      if (
        v.source.type === 'generated' &&
        (v.kind !== 'squircle' ||
          !b.variants.some((s) => s.id === v.source.from && s.source.type !== 'generated'))
      )
        throw Error('Missing original vector')
    }
  }
  return catalog
}
export function loadCatalog(root = '.', version) {
  const catalog = validateCatalog(JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')))
  if (version !== undefined && version !== catalog.version) throw Error('Catalog version unavailable')
  return catalog
}

export function readIcon(root, v) {
  const file = resolve(root, v.path)
  if (!realpathSync(file).startsWith(realpathSync(root) + sep) || !lstatSync(file).isFile())
    throw Error('Invalid asset path')
  const bytes = readFileSync(file)
  if (sha(bytes) !== v.sha256) throw Error('Digest mismatch for ' + v.path)
  return bytes.toString('utf8')
}

export function check(root = '.') {
  const catalog = loadCatalog(root)
  const count = {
    version: catalog.version,
    brands: catalog.brands.length,
    variants: 0,
    design: 0,
    web: 0,
    generated: 0,
  }
  for (const b of catalog.brands)
    for (const v of b.variants) {
      const svg = readIcon(root, v)
      if (svg !== normalize(svg, { external: v.source.type === 'web' }))
        throw Error('Noncanonical asset ' + v.path)
      const a = parseXml(svg).attrs
      if (+a.width !== v.width || +a.height !== v.height || measure(svg).color !== v.color)
        throw Error('Invalid dimensions or palette ' + v.path)
      if (v.source.type === 'generated') {
        const original = b.variants.find((s) => s.id === v.source.from)
        if (compose(readIcon(root, original)) !== svg) throw Error('Generated asset drift ' + v.path)
      }
      count.variants++
      count[v.source.type]++
    }
  return count
}

export function variant(brand, id, kind, locale, svg, source) {
  const { width, height } = parseXml(svg).attrs
  return {
    id,
    kind,
    locale,
    color: measure(svg).color,
    width: +width,
    height: +height,
    path: fileFor(brand, id),
    sha256: sha(svg),
    source,
  }
}

export function generated(brand, original, svg) {
  const output = compose(svg)
  return [
    variant(brand, 'squircle', 'squircle', original.locale, output, {
      type: 'generated',
      from: original.id,
      recipe: 'continuous-59-v1',
    }),
    output,
  ]
}

export function atomicWrite(path, body) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(tmp, body, { flag: 'wx' })
    renameSync(tmp, path)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
}

// Assets are immutable and content-checked. Repeating a write after interruption
// can complete the last catalog rename without replacing an existing variant.
export function stage(root, assets) {
  for (const [v, svg] of assets) {
    const target = join(root, v.path)
    if (sha(svg) !== v.sha256) throw Error('Asset digest mismatch')
    mkdirSync(dirname(target), { recursive: true })
    if (!realpathSync(dirname(target)).startsWith(realpathSync(root) + sep))
      throw Error('Invalid asset directory')
    if (existsSync(target)) readIcon(root, v)
    else atomicWrite(target, svg)
  }
}

export function search(catalog, query = '', limit = 20) {
  const q = query.toLowerCase().trim()
  let domain
  try {
    domain = domainOf(q)
  } catch {
    /* free text */
  }
  const ranked = []
  for (const b of catalog.brands) {
    const names = [b.id, b.name, ...b.aliases, ...b.domains].map((s) => s.toLowerCase())
    let score = 0
    if (domain && b.domains.includes(domain)) score = 5
    else if (names.includes(q)) score = 4
    else if (names.some((s) => s.startsWith(q))) score = 3
    else if (names.some((s) => s.includes(q))) score = 2
    else if (b.description.toLowerCase().includes(q)) score = 1
    if (score) ranked.push({ score, b })
  }
  return ranked
    .sort((a, b) => b.score - a.score || compare(a.b, b.b))
    .slice(0, limit)
    .map((x) => x.b)
}
