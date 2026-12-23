import { existsSync, readFileSync, mkdirSync, openSync, closeSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { getDomain } from 'tldts'
import { sha, normalize } from './svg.js'
import {
  domainOf,
  loadCatalog,
  generated,
  variant,
  stage,
  compare,
  validateCatalog,
  atomicWrite,
  json,
  readIcon,
} from './catalog.js'
import { discover } from './discover.js'

export async function intake(root, input, transport) {
  let domain = ''
  const response = (status, detail = {}) => ({ schemaVersion: 1, status, domain, ...detail })
  try {
    if (
      typeof input?.url !== 'string' ||
      (input.refresh !== undefined && typeof input.refresh !== 'boolean') ||
      (input.choice !== undefined && typeof input.choice !== 'string')
    )
      throw Error('Invalid input')
    domain = domainOf(input.url)
    if (input.choice !== undefined && !/^[0-9a-f]{64}$/.test(input.choice)) throw Error('Bad choice')
  } catch {
    return response('rejected', { reason: 'Use a public domain and a valid candidate ID' })
  }
  const home = join(root, '.private', 'intake')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const review = join(home, sha(domain) + '.json')
  let catalog = loadCatalog(root)
  const known = catalog.brands.find((b) => b.domains.includes(domain))
  const existing = () => {
    if (input.choice && !known.variants.some((v) => v.sha256 === input.choice))
      return response('conflict', { brandId: known.id, reason: 'Different artwork is already pinned' })
    for (const v of known.variants) readIcon(root, v)
    return response('unchanged', { brandId: known.id })
  }
  if (known && !input.refresh) return existing()
  let candidates
  if (existsSync(review) && !input.refresh) {
    candidates = JSON.parse(readFileSync(review, 'utf8'))
    for (const c of candidates) {
      if (sha(c.svg) !== c.id || normalize(c.svg, { external: true }) !== c.svg)
        throw Error('Invalid review snapshot')
    }
  } else {
    if (input.choice) return response('conflict', { reason: 'No current review for this choice' })
    try {
      const result = await discover(domain, transport)
      if (result.retry) return response('retry', { reason: 'Incomplete source scan' })
      candidates = result.candidates
    } catch (err) {
      if (/Non-public|Untrusted|Unknown public suffix/.test(err.message))
        return response('rejected', { reason: 'Public site required' })
      return response('retry', { reason: 'Could not complete source scan' })
    }
  }
  if (!candidates.length) return response('missing', { reason: 'No eligible vector found' })
  if (known) {
    if (candidates.every((c) => known.variants.some((v) => v.sha256 === c.id))) return existing()
    return response('conflict', {
      brandId: known.id,
      reason: 'Existing artwork is immutable',
      candidates,
    })
  }
  const marks = candidates.filter((c) => c.kind === 'mark')
  const options = marks.length ? marks : candidates
  const chosen = input.choice
    ? options.find((c) => c.id === input.choice)
    : options.length === 1
      ? options[0]
      : undefined
  if (!chosen) {
    if (input.choice) return response('conflict', { reason: 'Stale or unknown selection' })
    atomicWrite(review, json(candidates))
    return response('pending', { candidates: options })
  }
  const id = domain.replaceAll('.', '-')
  if (id.length > 96 || catalog.brands.some((b) => b.id === id))
    return response('conflict', { reason: 'Brand ID collision' })
  const brand = {
    id,
    name: domain,
    aliases: [getDomain(domain, { allowPrivateDomains: true }).split('.')[0]],
    description: 'Service logo for ' + domain + '.',
    domains: [domain],
    preferred: 'squircle',
    variants: [],
  }
  const assets = []
  for (const c of [chosen, ...(marks.length ? candidates.filter((v) => v.kind === 'wordmark') : [])]) {
    const v = variant(id, c.kind + '-' + c.id.slice(0, 16), c.kind, c.locale, c.svg, {
      type: 'web',
      domain,
    })
    brand.variants.push(v)
    assets.push([v, c.svg])
  }
  const square = generated(id, assets[0][0], chosen.svg)
  assets.push(square)
  brand.variants.push(square[0])
  brand.variants.sort(compare)
  const lock = join(home, 'write.lock')
  let fd
  try {
    fd = openSync(lock, 'wx')
    catalog = loadCatalog(root)
    if (catalog.brands.some((b) => b.id === id || b.domains.includes(domain)))
      return response('retry', { reason: 'Catalog changed during discovery' })
    catalog.brands.push(brand)
    catalog.brands.sort(compare)
    catalog.version = catalog.version.replace(/\d+$/, (x) => String(+x + 1))
    validateCatalog(catalog)
    stage(root, assets)
    atomicWrite(join(root, 'catalog.json'), json(catalog))
    if (existsSync(review)) unlinkSync(review)
    return response('added', { brandId: id })
  } catch (err) {
    if (err.code === 'EEXIST')
      return response('retry', { reason: 'Another catalog update is in progress' })
    if (/Digest mismatch|Invalid asset|Non-public/.test(err.message))
      return response('conflict', { reason: 'Existing or invalid data requires review' })
    throw err
  } finally {
    if (fd !== undefined) {
      closeSync(fd)
      unlinkSync(lock)
    }
  }
}
