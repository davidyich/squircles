import { createHash } from 'node:crypto'
import { SaxesParser } from 'saxes'
import { SVGPathData } from 'svg-pathdata'
import { Resvg } from '@resvg/resvg-js'
import contours from './contours.json' with { type: 'json' }

export const sha = (data) => createHash('sha256').update(data).digest('hex')
export const round = (n) => Number(n.toFixed(6))
export const element = (tag, attrs = {}, children = []) => ({ tag, attrs, children })
export function* walk(node) {
  yield node
  for (const child of node.children) yield* walk(child)
}

export function parseXml(input, section = false) {
  if (
    typeof input !== 'string' ||
    input.length > (section ? 32_000_000 : 2_000_000) ||
    /<!DOCTYPE|<!ENTITY|<!\[CDATA|<\?(?!xml\s)/i.test(input)
  )
    throw Error('Invalid SVG input')
  const parser = new SaxesParser()
  const stack = []
  let root,
    count = 0
  parser.on('opentag', ({ name, attributes }) => {
    if (++count > (section ? 100000 : 5000) || stack.length > 64) throw Error('SVG complexity limit')
    const node = element(name, attributes)
    if (stack.length) stack.at(-1).children.push(node)
    else root = node
    stack.push(node)
  })
  parser.on('closetag', () => stack.pop())
  parser.on('text', (s) => {
    if (s.trim() && !['title', 'desc'].includes(stack.at(-1)?.tag)) throw Error('Unexpected SVG text')
  })
  parser.write(input).close()
  if (root?.tag !== 'svg') throw Error('Expected SVG')
  return root
}

const tags = new Set(
  (
    'svg g defs path rect circle ellipse line polygon polyline clipPath mask use ' +
    'linearGradient radialGradient stop filter feFlood feBlend feGaussianBlur feColorMatrix feComposite feOffset'
  ).split(' '),
)
const attributes = new Set(
  (
    'id xmlns xmlns:xlink width height viewBox fill stroke d x y x1 y1 x2 y2 cx cy fx fy r rx ry ' +
    'fill-rule clip-rule fill-opacity stroke-opacity opacity transform clip-path mask maskUnits maskContentUnits ' +
    'clipPathUnits mask-type points gradientUnits gradientTransform stop-color offset stop-opacity stroke-width stroke-linecap ' +
    'stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset href xlink:href style preserveAspectRatio ' +
    'filter filterUnits color-interpolation-filters flood-opacity flood-color stdDeviation in in2 mode type values ' +
    'operator dx dy k1 k2 k3 k4 result shape-rendering color spreadMethod vector-effect'
  ).split(' '),
)
const number = /^[-+]?(?:\d*\.?\d+|\d+\.)(?:[Ee][+-]?\d+)?%?$/
const url = /^url\(#([^)]+)\)$/
export function reference(key, value) {
  if (/^(xlink:)?href$/.test(key)) return value.startsWith('#') ? value.slice(1) : undefined
  return url.exec(value)?.[1]
}
const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
export function serialize({ tag, attrs, children }) {
  const start =
    '<' +
    tag +
    Object.keys(attrs)
      .sort()
      .map((k) => ' ' + k + '="' + escape(attrs[k]) + '"')
      .join('')
  return children.length
    ? start + '>' + children.map(serialize).join('') + '</' + tag + '>'
    : start + '/>'
}

function checkAttr(key, value, tag) {
  if (!attributes.has(key)) throw Error('Unsupported SVG attribute ' + key)
  if (key === 'xmlns' && value === 'http://www.w3.org/2000/svg') return
  if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') return
  if (key === 'xmlns' || key === 'xmlns:xlink') throw Error('Invalid namespace')
  if (key === 'style') {
    if (
      !/^(mask-type:(alpha|luminance)|mix-blend-mode:(multiply|darken|lighten|difference|hard-light|overlay|soft-light))$/.test(
        value,
      )
    )
      throw Error('Unsafe style')
    return
  }
  if (key === 'd') {
    const commands = SVGPathData.parse(value)
    if (
      !commands.length ||
      commands[0].type !== SVGPathData.MOVE_TO ||
      commands.length > 30000 ||
      commands.some((c) => Object.values(c).some((n) => typeof n === 'number' && !(Math.abs(n) <= 1e7)))
    )
      throw Error('Invalid path')
    return
  }
  if (key === 'href' || key === 'xlink:href') {
    if (!['use', 'linearGradient', 'radialGradient'].includes(tag) || !/^#v\d+$/.test(value))
      throw Error('External reference')
    return
  }
  if (key === 'transform' || key === 'gradientTransform') {
    if (!/^(?:(?:matrix|translate|scale|rotate|skew[XY])\([\d.eE, +\-]+\)[ ,]*)+$/.test(value))
      throw Error('Invalid transform')
    return
  }
  if (['fill', 'stroke', 'stop-color', 'color', 'flood-color'].includes(key)) {
    if (
      !/^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|[a-z]+|rgba?\([\d.% ,/]+\)|url\(#v\d+\))$/i.test(value)
    )
      throw Error('Invalid paint')
    return
  }
  if (['clip-path', 'filter', 'mask'].includes(key)) {
    if (!/^(url\(#v\d+\)|none)$/.test(value)) throw Error('Invalid resource')
    return
  }
  if (
    [
      'x',
      'y',
      'x1',
      'y1',
      'x2',
      'y2',
      'cx',
      'cy',
      'rx',
      'ry',
      'r',
      'width',
      'height',
      'stroke-width',
      'opacity',
    ].includes(key) &&
    (!number.test(value) || Math.abs(parseFloat(value)) > 1e7)
  )
    throw Error('Invalid dimension')
  if (!/^[\w .,+%\-]+$/.test(value) || value.length > (key === 'points' ? 200000 : 2048))
    throw Error('Invalid attribute')
}

function clean(node, external) {
  if (node.children.some((c) => ['title', 'desc'].includes(c.tag) && c.children.length))
    throw Error('Unexpected metadata content')
  if (!tags.has(node.tag)) throw Error('Unsupported SVG element ' + node.tag)
  const attrs = node.attrs
  // Prefer the explicit sRGB fallback over an exporter's Display P3 override.
  const paint =
    /^fill:(#[\da-fA-F]{6}|black|white);(?:fill:color\(display-p3 [\d. ]+\);)?fill-opacity:1;$/.exec(
      attrs.style,
    )
  if (paint) {
    attrs.fill = paint[1]
    delete attrs.style
  }
  if (attrs.style === 'mask-type:alpha') {
    attrs['mask-type'] = 'alpha'
    delete attrs.style
  }
  if (external) {
    for (const k of ['role', 'aria-label', 'aria-hidden', 'focusable']) delete attrs[k]
    if (node.tag === 'filter') {
      const refs = new Map(
        ['SourceAlpha', 'SourceGraphic', 'FillPaint', 'StrokePaint'].map((x) => [x, x]),
      )
      for (const child of node.children) {
        for (const k of ['in', 'in2'])
          if (child.attrs[k]) {
            if (!refs.has(child.attrs[k])) throw Error('Unknown filter input')
            child.attrs[k] = refs.get(child.attrs[k])
          }
        if (child.attrs.result) {
          const name = 'fx' + refs.size
          refs.set(child.attrs.result, name)
          child.attrs.result = name
        }
      }
    }
  }
  node.children = node.children.filter((c) => !['title', 'desc'].includes(c.tag))
  for (const child of node.children) clean(child, external)
}

export function normalize(input, { external = false } = {}) {
  if (external && Buffer.byteLength(input) > 512000) throw Error('Oversize remote SVG')
  const root = parseXml(input)
  clean(root, external)
  const a = root.attrs
  for (const k of ['width', 'height'])
    if (a[k]) {
      if (a.viewBox && /^[0-9.]+em$/.test(a[k])) delete a[k]
      else a[k] = a[k].replace(/px$/, '')
    }
  const vb = (a.viewBox || '0 0 ' + a.width + ' ' + a.height)
    .trim()
    .split(/[ ,\s]+/)
    .map(Number)
  if (vb.length !== 4 || !vb.every(Number.isFinite)) throw Error('Invalid viewBox')
  const [, , w, h] = vb
  if (!(w > 0 && h > 0 && Math.max(w, h) <= 1e6 && Math.max(w / h, h / w) <= 80))
    throw Error('Invalid aspect')
  for (const [key, size] of [
    ['width', w],
    ['height', h],
  ]) {
    if (!a[key] || a[key].endsWith('%')) a[key] = String(size)
    if (!(+a[key] > 0 && +a[key] <= 8192)) throw Error('Invalid size')
  }
  if (external) {
    let filters = 0,
      primitives = 0
    for (const n of walk(root)) {
      if (n.tag === 'filter') {
        if (
          ++filters > 20 ||
          n.attrs.filterUnits !== 'userSpaceOnUse' ||
          !(
            +n.attrs.width > 0 &&
            +n.attrs.width <= w * 4 &&
            +n.attrs.height > 0 &&
            +n.attrs.height <= h * 4
          )
        )
          throw Error('Excessive filter')
      }
      if (n.tag.startsWith('fe') && ++primitives > 96) throw Error('Too many filter operations')
      if (
        n.tag === 'feGaussianBlur' &&
        !(+n.attrs.stdDeviation >= 0 && +n.attrs.stdDeviation <= Math.min(64, w, h))
      )
        throw Error('Excessive blur')
    }
  }
  if (a.xmlns && a.xmlns !== 'http://www.w3.org/2000/svg') throw Error('Invalid namespace')
  a.xmlns = 'http://www.w3.org/2000/svg'
  a.viewBox = vb.join(' ')
  const byId = new Map(),
    names = new Map(),
    links = new Map()
  for (const n of walk(root)) {
    if (n !== root && n.tag === 'svg') throw Error('Nested document')
    const id = n.attrs.id
    if (id) {
      if (byId.has(id)) throw Error('Duplicate SVG ID')
      byId.set(id, n)
      delete n.attrs.id
    }
  }
  for (const n of walk(root)) {
    for (const k of Object.keys(n.attrs).sort()) {
      let v = n.attrs[k]
      const id = reference(k, v)
      if (id) {
        const target = byId.get(id)
        if (!target) throw Error('Missing SVG resource')
        if (!names.has(id)) names.set(id, 'v' + names.size)
        v = k.endsWith('href') ? '#' + names.get(id) : 'url(#' + names.get(id) + ')'
        n.attrs[k] = v
        if (!links.has(n)) links.set(n, [])
        links.get(n).push(target)
      }
      checkAttr(k, v, n.tag)
    }
  }
  for (const [id, name] of names) byId.get(id).attrs.id = name
  let cost = 0
  function visit(n, depth) {
    if (++cost > 50000 || depth > 96) throw Error('Cyclic or excessive SVG references')
    for (const child of n.children) visit(child, depth + 1)
    for (const link of links.get(n) || []) visit(link, depth + 1)
  }
  visit(root, 0)
  const svg = serialize(root) + '\n'
  if (Buffer.byteLength(svg) > (external ? 512000 : 2000000)) throw Error('SVG is too large')
  return svg
}

export function render(svg, size = 96) {
  const a = parseXml(svg).attrs
  const mode = +a.width >= +a.height ? 'width' : 'height'
  return new Resvg(svg, { fitTo: { mode, value: size }, font: { loadSystemFonts: false } }).render()
}

export function measure(svg, size = 96) {
  const image = render(svg, size)
  const { width, height, pixels } = image
  let left = width,
    top = height,
    right = -1,
    bottom = -1,
    light = 0,
    sum = 0,
    chromatic = 0,
    dark = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2],
        a = pixels[i + 3]
      if (a < 24) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
      if (Math.max(r, g, b) - Math.min(r, g, b) > 9) chromatic += a
      if (r + g + b < 128) dark += a
      light += (r * 0.2126 + g * 0.7152 + b * 0.0722) * a
      sum += a
    }
  if (!sum) throw Error('Empty artwork')
  return {
    width,
    height,
    pixels,
    bounds: [left, top, right + 1, bottom + 1],
    color: chromatic / sum > 0.001 ? 'color' : 'mono',
    luminance: light / sum,
    dark: dark / sum,
  }
}

export function compose(input) {
  const svg = normalize(input)
  const {
    width,
    height,
    pixels,
    bounds: [l, t, r, b],
    luminance,
  } = measure(svg, 512)
  const root = parseXml(svg)
  const [x, y, w, h] = root.attrs.viewBox.split(' ').map(Number)
  const corners = [width + 1, width * 2 - 2, width * (height - 2) + 1, width * (height - 1) - 2]
  const tile = width === height && corners.every((i) => pixels[i * 4 + 3] === 255)
  const edge = pixels.subarray(corners[0] * 4, corners[0] * 4 + 3)
  const flat = tile && corners.every((i) => edge.every((c, j) => c === pixels[i * 4 + j]))
  const scale = (flat ? 72 : tile ? 84 : 58.14) / Math.max(((r - l) * w) / width, ((b - t) * h) / height)
  const cx = x + ((l + r) * w) / (2 * width),
    cy = y + ((t + b) * h) / (2 * height)
  const bg = flat
    ? '#' + Buffer.from(edge).toString('hex').toUpperCase()
    : luminance > 168
      ? '#121212'
      : '#FFFFFF'
  for (const k of ['width', 'height', 'viewBox', 'xmlns', 'preserveAspectRatio']) delete root.attrs[k]
  root.tag = 'g'
  const tr =
    'translate(50 50) scale(' + round(scale) + ') translate(' + round(-cx) + ' ' + round(-cy) + ')'
  const elClip = () =>
    element('clipPath', { id: 'sourceBounds' }, [element('rect', { x, y, width: w, height: h })])
  return normalize(
    serialize(
      element(
        'svg',
        {
          width: 100,
          height: 100,
          viewBox: '0 0 100 100',
          xmlns: 'http://www.w3.org/2000/svg',
          'xmlns:xlink': 'http://www.w3.org/1999/xlink',
        },
        [
          element('defs', {}, [
            element('clipPath', { id: 'shape' }, [
              element('path', { d: contours[59], transform: 'translate(8 8)' }),
            ]),
            elClip(),
          ]),
          element('g', { 'clip-path': 'url(#shape)' }, [
            element('path', { d: contours[59], transform: 'translate(8 8)', fill: bg }),
            element('g', { transform: tr, 'clip-path': 'url(#sourceBounds)' }, [root]),
          ]),
        ],
      ),
    ),
  )
}
