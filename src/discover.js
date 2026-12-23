import { request } from 'node:https'
import { lookup } from 'node:dns/promises'
import { parse as parseDomain } from 'tldts'
import ipaddr from 'ipaddr.js'
import { parse, serializeOuter } from 'parse5'
import { measure, normalize, sha } from './svg.js'
import { domainOf } from './catalog.js'

export function isPublic(address) {
  try {
    const ip = ipaddr.parse(address)
    if (ip.range() !== 'unicast') return false
    if (ip.kind() === 'ipv6')
      return (
        ip.match(ipaddr.parse('2000::'), 3) &&
        !ip.match(ipaddr.parse('2001::'), 23) &&
        !ip.match(ipaddr.parse('3fff::'), 20)
      )
    return !ip.match(ipaddr.parse('192.0.0.0'), 24)
  } catch {
    return false
  }
}

function site(host) {
  const p = parseDomain(host, { allowPrivateDomains: true })
  if (!p.domain || !(p.isIcann || p.isPrivate)) throw Error('Unknown public suffix')
  return p.domain
}

export function checkedUrl(value, home) {
  const u = new URL(value, home)
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    u.href.length > 2048 ||
    site(domainOf(u.href)) !== site(domainOf(home.href))
  )
    throw Error('Untrusted source')
  u.hash = ''
  return u
}

export async function fetchPublic(url, home, signal, resolve = lookup) {
  const target = checkedUrl(url, home)
  const { hostname } = target
  const records = await resolve(hostname, { all: true, verbatim: true })
  if (!records.length || records.some((r) => !isPublic(r.address))) throw Error('Non-public destination')
  const record = records.find((r) => r.family === 4) || records[0]
  return new Promise((done, fail) => {
    const req = request(
      target,
      {
        agent: false,
        signal,
        maxHeaderSize: 16384,
        autoSelectFamily: false,
        servername: hostname,
        family: record.family,
        lookup: (_host, _options, cb) => cb(null, record.address, record.family),
        headers: {
          Accept: 'text/html,image/svg+xml',
          'Accept-Encoding': 'identity',
          'User-Agent': 'Squircles-Catalog/1',
        },
      },
      (res) => {
        const stop = (reason) => {
          res.destroy()
          fail(Error(reason))
        }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          done({ redirect: res.headers.location })
          res.destroy()
          return
        }
        if (res.statusCode === 429 || res.statusCode >= 500) return stop('Temporary upstream failure')
        if (res.statusCode !== 200) {
          done({ body: '', type: '' })
          res.destroy()
          return
        }
        if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')
          return stop('Encoded source')
        const chunks = []
        let length = 0
        res.on('error', fail)
        res.on('data', (chunk) => {
          length += chunk.length
          if (length > 512000) return stop('Oversize response')
          chunks.push(chunk)
        })
        res.on('end', () =>
          done({
            body: Buffer.concat(chunks).toString('utf8'),
            type: String(res.headers['content-type'] || '')
              .split(';')[0]
              .toLowerCase(),
          }),
        )
      },
    )
    req.setTimeout(5000, () => req.destroy(Error('Timeout')))
    req.on('error', fail)
    req.end()
  })
}

function sources(html, domain) {
  const identity = site(domain).split('.')[0].replace(/-/g, '')
  function owned(a) {
    const text = (a.alt || a['aria-label'] || a.title || '').toLowerCase()
    const tokens = text
      .normalize('NFKC')
      .replace(/\b(?:logo|mark|wordmark|brand|logotype|icon|dark|light|horizontal|white|black)\b/g, '')
      .replace(/[^\p{L}\d]/gu, '')
    if (tokens) return tokens === identity || tokens === domain.replace(/[.-]/g, '')
    const file = (a.src || '').split('/').at(-1).toLowerCase()
    if (/partner|customer|sponsor|trusted-by/i.test(a.src || '')) return false
    return (
      /^(?:logo|wordmark|brandmark)(?:[-_.](?:dark|light|color|mono|white|black|en|ru))*\.svg$/i.test(
        file,
      ) ||
      (!a.src && /^(?:logo|brandmark|wordmark)$/.test(a.id || a.class || text))
    )
  }
  const results = []
  const queue = [[parse(html), 'und']]
  while (queue.length && results.length < 21) {
    const [node, inherited] = queue.pop()
    const a = Object.fromEntries((node.attrs || []).map((attr) => [attr.name, attr.value]))
    const lang = (a.lang || inherited).toLowerCase().split('-')[0]
    const locale = /^[a-z]{2,3}$/.test(lang) ? lang : 'und'
    const label = [a.id, a.class, a.alt, a['aria-label'], a.title].join(' ')
    const add = (path, kind, inline) => results.push({ path, kind, locale, inline })
    const kind = /wordmark|logotype|horizontal/i.test(label + ' ' + a.src) ? 'wordmark' : 'mark'
    if (node.tagName === 'link' && /\bicon\b/i.test(a.rel) && a.href) add(a.href, 'mark')
    if (node.tagName === 'meta' && /^(og:logo|logo)$/i.test(a.property || a.itemprop) && a.content)
      add(a.content, 'mark')
    if (node.tagName === 'img' && a.src && owned(a)) add(a.src, kind)
    if (node.tagName === 'svg' && owned(a)) {
      node.attrs = node.attrs.filter(
        (attr) =>
          !attr.name.startsWith('data-') &&
          !['class', 'role', 'aria-hidden', 'aria-label', 'focusable'].includes(attr.name),
      )
      add(null, kind, serializeOuter(node))
    }
    if (!['script', 'template', 'noscript', 'svg'].includes(node.tagName)) {
      for (let i = (node.childNodes?.length || 0) - 1; i >= 0; i--)
        queue.push([node.childNodes[i], locale])
    }
  }
  return results
}

export async function discover(domain, transport = fetchPublic) {
  const home = new URL('https://' + domain + '/')
  site(domain)
  const signal = AbortSignal.timeout(18000)
  let remaining = 12
  async function get(value) {
    let target = checkedUrl(value, home)
    for (let hops = 0; hops < 4; hops++) {
      if (--remaining < 0) throw Error('Request limit')
      signal.throwIfAborted()
      const response = await new Promise((resolve, reject) => {
        const abort = () => reject(Error('Deadline'))
        signal.addEventListener('abort', abort, { once: true })
        Promise.resolve(transport(target, home, signal))
          .then(resolve, reject)
          .finally(() => signal.removeEventListener('abort', abort))
      })
      if (!response.redirect) return { ...response, target }
      target = checkedUrl(new URL(response.redirect, target), home)
    }
    throw Error('Redirect limit')
  }
  const { body, type, target } = await get(home)
  const found =
    type === 'image/svg+xml'
      ? [{ inline: body, kind: 'mark', locale: 'und' }]
      : type === 'text/html'
        ? sources(body, domain)
        : []
  if (found.length > 20) return { candidates: [], retry: true }
  const candidates = [],
    seen = new Set(),
    fetched = new Map()
  let retry = false,
    bytes = 0
  for (const source of found) {
    if (candidates.length === 8 || bytes >= 1000000) {
      retry = true
      break
    }
    let svg = source.inline
    if (!svg) {
      let url
      try {
        url = checkedUrl(new URL(source.path, target), home)
      } catch {
        continue
      }
      if (!/\.svg$/i.test(url.pathname)) continue
      if (!fetched.has(url.href)) {
        try {
          fetched.set(url.href, await get(url))
        } catch {
          retry = true
          continue
        }
      }
      const response = fetched.get(url.href)
      if (response.type !== 'image/svg+xml') continue
      svg = response.body
    }
    try {
      const data = normalize(svg, { external: true })
      const m = measure(data, 192)
      // A full viewport of one solid paint has no identifiable mark.
      if (m.pixels.every((value, i) => value === m.pixels[i % 4])) continue
      const kind = m.width > 1.9 * m.height ? 'wordmark' : source.kind
      const fingerprint = sha(Buffer.concat([Buffer.from([m.width, m.height]), m.pixels]))
      if (seen.has(fingerprint)) continue
      seen.add(fingerprint)
      bytes += Buffer.byteLength(data)
      candidates.push({
        id: sha(data),
        kind,
        color: m.color,
        locale: kind === 'wordmark' ? source.locale : 'und',
        svg: data,
      })
    } catch {
      /* Invalid, unsafe, raster or empty sources never become candidates. */
    }
  }
  return { candidates, retry }
}
