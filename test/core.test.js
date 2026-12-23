import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Ajv from 'ajv'
import { compose, normalize, sha, measure } from '../src/svg.js'
import {
  loadCatalog,
  search,
  domainOf,
  readIcon,
  validateCatalog,
  stage,
  json,
  atomicWrite,
  check,
} from '../src/catalog.js'
import { intake } from '../src/intake.js'
import { designBundle, exportSelection } from '../src/design.js'
import { isPublic, checkedUrl, fetchPublic } from '../src/discover.js'
import { pack, sync } from '../src/pack.js'
import contours from '../src/contours.json' with { type: 'json' }
import responseSchema from '../schema/intake.schema.json' with { type: 'json' }

const base = loadCatalog()
const response = new Ajv().compile(responseSchema)
const mark = '<svg viewBox="0 0 20 20"><path d="M3 4H17V16H3Z" fill="#113399"/></svg>'
const other = '<svg width="24" height="24"><circle cx="12" cy="12" r="10" fill="#993311"/></svg>'
const wide = '<svg viewBox="0 0 90 20"><path d="M1 1H89V10H1Z"/></svg>'
const bitmap = '<svg width="20" height="20"><image href="data:image/png;base64,AAAA"/></svg>'
const reg = { url: 'https://www.example.com/path?private=not-for-export#fragment' }
const html = (...names) => names.map((n) => '<img alt="Example logo" src="/' + n + '.svg">').join('')
function transport(body, files) {
  return async (url) => {
    assert.equal(url.hostname, 'example.com')
    if (url.pathname === '/') return { type: 'text/html', body }
    const file = files[url.pathname.slice(1, -4)]
    if (!file) throw Error('Network error')
    return { type: 'image/svg+xml', body: file }
  }
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'squircles-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const catalog = { ...base, brands: base.brands.filter((b) => b.id === 'notion') }
  atomicWrite(join(dir, 'catalog.json'), json(catalog))
  stage(
    dir,
    catalog.brands[0].variants.map((v) => [v, readIcon('.', v)]),
  )
  return dir
}
async function request(...args) {
  const r = await intake(...args)
  assert.ok(response(r), JSON.stringify(response.errors))
  return r
}
test('domain, alias, descriptions and localized artwork', () => {
  assert.equal(domainOf('https://WWW.Notion.so/abc?ignored'), 'notion.so')
  assert.equal(search(base, 'https://www.notion.so/path')[0].id, 'notion')
  assert.equal(search(base, 'Ноушен')[0].id, 'notion')
  assert.ok(search(base, 'knowledge management').some((b) => b.id === 'notion'))
  assert.equal(search(base, 'does-not-exist-here').length, 0)
  const pay = search(base, 'pay.yandex.ru')[0]
  assert.deepEqual(
    pay.variants.filter((v) => v.kind === 'wordmark').map((v) => v.locale),
    ['en', 'ru'],
  )
  assert.equal(pay.variants.find((v) => v.id === pay.preferred).kind, 'squircle')
  assert.ok(pay.variants.some((v) => v.color === 'mono'))
  assert.throws(() => loadCatalog('.', '0.0.0'), /version/)
})
test('continuous path, authored offsets, deterministic generation and alpha', () => {
  const dodo = base.brands.find((b) => b.id === 'dodo')
  const svg = readIcon(
    '.',
    dodo.variants.find((v) => v.id === dodo.preferred),
  )
  assert.ok(svg.includes(contours[59]))
  assert.notEqual(contours[59], contours[60])
  assert.equal((contours[59].match(/C/g) || []).length, 12)
  const generated = compose(mark)
  assert.equal(generated, compose(normalize(mark)))
  assert.deepEqual(measure(generated, 100).bounds, [8, 8, 92, 92])
  assert.equal(measure(generated, 100).pixels[3], 0)
  assert.ok(!generated.includes('rx='))
  assert.equal(sha(generated), sha(normalize(generated)))
})
test('malformed, scripted, linked, raster, empty, cyclic and oversized input fails closed', () => {
  for (const svg of [
    bitmap,
    '<svg>',
    '<svg><path/></svg>',
    mark.replace('H17', '?'),
    '<!DOCTYPE svg>' + mark,
    mark.replace('<path', '<script/><path'),
    mark.replace('fill=', 'onclick="no()" fill='),
    mark.replace('</svg>', '<image href="icon.png"/></svg>'),
    mark.replace('</svg>', '<foreignObject/></svg>'),
    mark.replace('#113399', 'url(https://example.com/i.svg)'),
    mark.replace('<path', '<use href="#loop" id="loop"/><path'),
    mark.replace('<path', '<filter id="f" width="9999999" height="4"/><path'),
    mark.replace('20 20', '0 0'),
    '<svg width="20" height="20"/>',
  ]) {
    assert.throws(() => measure(normalize(svg, { external: true })), svg)
  }
  const sanitized = normalize(mark.replace('<path', '<title>Do not publish</title><path id="internal"'))
  assert.doesNotMatch(sanitized, /internal|publish/)
})
test('domain and network checks reject unsafe destinations before a request', async () => {
  for (const value of [
    'http://127.0.0.1',
    '[::1]',
    'https://user@example.com/',
    'localhost',
    'file:///no',
    'https://example.com:8080',
    'foo.internal',
  ])
    assert.throws(() => domainOf(value))
  for (const address of [
    '10.0.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '192.168.1.1',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '100.64.0.1',
  ])
    assert.equal(isPublic(address), false, address)
  const u = new URL('https://example.com/')
  assert.throws(() => checkedUrl('https://elsewhere.org', u))
  assert.throws(() => checkedUrl('http://example.com', u))
  await assert.rejects(
    fetchPublic(u, u, AbortSignal.timeout(500), async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]),
    /Non-public/,
  )
})
test('single verified mark and localized wordmark auto-add, then stable retry and design exchange', async (t) => {
  const root = fixture(t)
  const source =
    '<link rel="icon" href="/a.svg">' +
    html('b') +
    '<div lang="ru"><img alt="Example wordmark" src="/text.svg"></div>'
  const r = await request(root, reg, transport(source, { a: mark, b: mark, text: wide }))
  assert.equal(r.status, 'added')
  const c = loadCatalog(root)
  const b = c.brands.find((b) => b.id === r.brandId)
  assert.equal(b.variants.length, 3)
  assert.equal(b.variants.find((v) => v.kind === 'wordmark').locale, 'ru')
  assert.doesNotMatch(json(c), /not-for-export|fragment|private=/)
  assert.equal((await request(root, reg, () => assert.fail())).status, 'unchanged')
  assert.equal(
    (await request(root, { ...reg, refresh: true }, transport(html('other'), { other }))).status,
    'conflict',
  )
  assert.deepEqual(loadCatalog(root), c)
  const bundle = designBundle(root, b.id)
  assert.equal(bundle.items.length, 3)
  assert.throws(() => designBundle(root, 'notion'))
  const file = join(root, 'returned.json')
  writeFileSync(
    file,
    json({
      schemaVersion: 1,
      items: [...bundle.items, { svg: bitmap }, { svg: other, name: 'Squircles / existing' }],
    }),
  )
  assert.deepEqual(
    exportSelection(root, file).map((x) => x.status),
    ['unchanged', 'unchanged', 'unchanged', 'rejected', 'conflict'],
  )
  assert.deepEqual(loadCatalog(root), c)
  assert.equal(check(root).web, 2)
})
test('two marks stay private and require a valid choice, retries preserve that choice', async (t) => {
  const root = fixture(t),
    before = loadCatalog(root)
  const result = await request(root, reg, transport(html('a', 'b'), { a: mark, b: other }))
  assert.equal(result.status, 'pending')
  assert.equal(result.candidates.length, 2)
  assert.deepEqual(loadCatalog(root), before)
  assert.equal(existsSync(join(root, 'icons', 'example-com')), false)
  const offline = () => assert.fail('Should use review snapshot')
  assert.deepEqual(await request(root, reg, offline), result)
  assert.equal((await request(root, { ...reg, choice: 'a'.repeat(64) }, offline)).status, 'conflict')
  const input = { ...reg, choice: result.candidates[1].id }
  assert.equal((await request(root, input, offline)).status, 'added')
  assert.equal((await request(root, input, offline)).status, 'unchanged')
  assert.equal(
    (await request(root, { ...reg, choice: result.candidates[0].id }, offline)).status,
    'conflict',
  )
  assert.ok(!json(loadCatalog(root)).includes(result.candidates[0].id))
})
test('partial failures retry, raster-only and partner logos remain missing', async (t) => {
  const root = fixture(t)
  assert.equal((await request(root, { url: '127.0.0.1' })).status, 'rejected')
  assert.equal((await request(root, reg, transport(html('a'), { a: bitmap }))).status, 'missing')
  assert.equal(
    (await request(root, reg, transport('<img src="/partners/logo.svg" alt="Other logo">', {}))).status,
    'missing',
  )
  assert.equal((await request(root, reg, transport(html('a', 'b'), { a: mark }))).status, 'retry')
  assert.equal(loadCatalog(root).version, base.version)
  assert.equal(
    (await request(root, reg, transport(html('a', 'b'), { a: mark, b: mark }))).status,
    'added',
  )
  assert.equal((await request(root, { url: 'notion.so' })).status, 'unchanged')
})
test('schema rejects private fields, mismatched paths and duplicate identifiers', () => {
  for (const mutate of [
    (b) => (b.fileKey = 'unpublished'),
    (b) => b.aliases.push('private@example.com'),
    (b) => (b.variants[0].path = '../outside'),
    (b) => b.variants.push({ ...b.variants[0], color: 'mono' }),
  ]) {
    const data = structuredClone(base)
    mutate(data.brands[0])
    assert.throws(() => validateCatalog(data))
  }
})
test('versioned pack is reproducible, fails closed and recovers after retry', (t) => {
  const root = fixture(t)
  const release = pack(root)
  const bytes = readFileSync(join(root, 'dist', release.archive))
  assert.deepEqual(pack(root), release)
  const target = join(root, 'consumer')
  assert.throws(() => sync(bytes, 'f'.repeat(64), target), /digest/)
  assert.equal(sync(bytes, release.sha256, target).status, 'installed')
  assert.equal(sync(bytes, release.sha256, target).status, 'unchanged')
  assert.deepEqual(loadCatalog(join(target, release.version)), loadCatalog(root))
  const v = loadCatalog(root).brands[0].variants[0]
  writeFileSync(join(root, v.path), 'corrupt')
  assert.throws(() => pack(root), /Digest/)
  assert.equal(loadCatalog(join(target, release.version)).version, release.version)
})

test('blank artwork, cross-site redirects and incomplete reviews cannot publish', async (t) => {
  const root = fixture(t)
  const blank = '<svg width="32" height="32"><rect width="32" height="32" fill="#ccc"/></svg>'
  assert.equal((await request(root, reg, transport(html('a'), { a: blank }))).status, 'missing')
  assert.equal(
    (await request(root, reg, async () => ({ redirect: 'https://other.org/' }))).status,
    'rejected',
  )
  assert.equal(
    (await request(root, reg, transport(html(...Array(23).fill('a')), { a: mark }))).status,
    'retry',
  )
  assert.equal(loadCatalog(root).brands.length, 1)
})
test('changing a published release or installing an older snapshot is rejected', (t) => {
  const root = fixture(t)
  const release = pack(root)
  const bytes = readFileSync(join(root, 'dist', release.archive))
  const catalog = loadCatalog(root)
  catalog.brands[0].description = 'A different description'
  atomicWrite(join(root, 'catalog.json'), json(catalog))
  assert.throws(() => pack(root), /already built/)
  const target = join(root, 'store')
  atomicWrite(join(target, 'current.json'), json({ version: '99.0.0', sha256: '0'.repeat(64) }))
  assert.throws(() => sync(bytes, release.sha256, target), /downgrade/)
})
