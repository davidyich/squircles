// Offline import of a Figma section and its matching geometry inventory.
// Intermediate files can contain private labels. Only reviewed variants leave staging.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseXml,
  walk,
  serialize,
  normalize,
  reference,
  measure,
  round,
  element as el,
} from '../src/svg.js'
import contours from '../src/contours.json' with { type: 'json' }

// Exported conic gradients use a foreignObject. Rebuild the stops as overlapping
// vector sectors under the original clip and transformation. Never retain HTML.
function sectors(foreign) {
  const style = foreign.children[0]?.attrs.style || ''
  if (!style.startsWith('background:conic-gradient(from 90deg,')) throw Error('Unsupported gradient')
  const stops = [...style.matchAll(/rgba\((\d+), (\d+), (\d+), 1\) ([\d.]+)deg/g)].map((m) =>
    m.slice(1).map(Number),
  )
  if (stops[0]?.[3] !== 0 || stops.at(-1)?.[3] !== 360) throw Error('Missing gradient stops')
  const ray = (a) =>
    [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)].map((n) => round(2000 * n)).join(' ')
  const pieces = []
  for (let a = 0; a < 360; a += 2) {
    const i = stops.findIndex((s) => s[3] > a)
    const lo = stops[i - 1],
      hi = stops[i]
    const fill =
      '#' +
      lo
        .slice(0, 3)
        .map((c, j) =>
          Math.round(c + ((hi[j] - c) * (a - lo[3])) / (hi[3] - lo[3]))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    pieces.push(el('path', { fill, d: 'M0 0L' + ray(a) + 'L' + ray(a + 4) + 'Z' }))
  }
  return el('g', {}, pieces)
}

function dependencies(group, library) {
  const result = new Map()
  function add(node) {
    for (const n of walk(node))
      for (const [k, v] of Object.entries(n.attrs)) {
        const id = reference(k, v)
        if (id && library.has(id) && !result.has(id)) {
          const dep = structuredClone(library.get(id))
          result.set(id, dep)
          add(dep)
        }
      }
  }
  add(group)
  return [...result.values()]
}

// A repeated white mask and contiguous horizontal color bands encode one
// gradient. Preserve every paint stop on the one shared outline, avoiding
// seams caused by separately antialiasing hundreds of subpixel masks.
function consolidateBands(group) {
  const nodes = [...walk(group)]
  const masks = nodes.filter((n) => n.tag === 'mask')
  const bands = nodes.filter((n) => n.tag === 'g' && n.attrs.mask).map((n) => n.children[0]?.attrs)
  if (masks.length !== 256 || bands.length !== 256) throw Error('Changed gradient structure')
  const outlines = masks.map((m) => m.children[0]?.children[0]?.attrs.d)
  const slices = bands.map((b) => /^M[\d.]+ ([\d.]+)H[\d.]+V([\d.]+)H[\d.]+V[\d.]+Z$/.exec(b.d))
  if (!outlines[0] || new Set(outlines).size !== 1 || slices.some((m) => !m))
    throw Error('Changed gradient geometry')
  const y = (i) => round((+slices[i][1] + +slices[i][2]) / 2)
  const gradient = el(
    'linearGradient',
    { id: 'bands', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: y(0), y2: y(255) },
    bands.map((b, i) => el('stop', { offset: round(i / 255), 'stop-color': b.fill })),
  )
  for (const parent of nodes)
    parent.children = parent.children.filter((n) => n.tag !== 'mask' && !n.attrs.mask)
  group.children.push(el('defs', {}, [gradient]), el('path', { d: outlines[0], fill: 'url(#bands)' }))
}

function convert(node, library, row, scale, x, y) {
  const [, , , , , w, h, , , , corners] = row
  const group = structuredClone(node)
  if (row[1] === 'gemini_w_1') {
    // The source masks a single larger gradient plane with a solid wordmark.
    // Use its outline as the gradient shape for renderers that cull the mask.
    const paths = [...walk(group)].filter((n) => n.tag === 'path')
    if (
      paths.length !== 2 ||
      paths[0].attrs.fill !== 'white' ||
      !paths[1].attrs.fill.startsWith('url(#')
    )
      throw Error('Changed mask')
    paths[0].attrs.fill = paths[1].attrs.fill
    group.children = [paths[0]]
  }
  if (
    ['gosuslugi_sq', 'gosuslugi_f', 'gosuslugi_c'].includes(row[1]) &&
    [...walk(group)].some((n) => n.tag === 'mask')
  )
    consolidateBands(group)
  const defs = dependencies(group, library)
  const outline = corners.find((c) => c[0] === 'F' && c[7] && contours[c[6]])
  const format = (x, y, k) => 'translate(' + round(x) + ' ' + round(y) + ') scale(' + round(k) + ')'
  const root = el(
    'svg',
    {
      width: round(w),
      height: round(h),
      viewBox: '0 0 ' + round(w) + ' ' + round(h),
      fill: 'none',
      xmlns: 'http://www.w3.org/2000/svg',
      'xmlns:xlink': 'http://www.w3.org/1999/xlink',
    },
    [],
  )
  if (defs.length || outline) root.children.push(el('defs', {}, defs))
  const art = el('g', { transform: format(-x / scale, -y / scale, 1 / scale) }, [group])
  if (outline) {
    const [, left, top, width, , , smooth] = outline
    defs.push(
      el('clipPath', { id: 'outline' }, [
        el('path', { d: contours[smooth], transform: format(left, top, width / 84) }),
      ]),
    )
    root.children.push(el('g', { 'clip-path': 'url(#outline)' }, [art]))
  } else root.children.push(art)
  for (const n of walk(root)) {
    n.children = n.children.map((child) => (child.tag === 'foreignObject' ? sectors(child) : child))
    const a = n.attrs
    for (const key of Object.keys(a)) if (key.startsWith('data-')) delete a[key]
    if (n.tag === 'image' || n.tag === 'pattern') throw Error('Raster dependency')
    if (n.tag === 'mask' && a.style === 'mask-type:alpha') {
      a['mask-type'] = 'alpha'
      delete a.style
    }
    if (n.tag === 'feGaussianBlur') a.stdDeviation = String(round(+a.stdDeviation * scale))
    if (n.tag === 'feOffset')
      for (const axis of ['dx', 'dy']) if (a[axis]) a[axis] = String(round(+a[axis] * scale))
    // Some exporters scale coordinates but leave the default 1px stroke,
    // corner radius and inset in unscaled canvas units.
    if (
      outline &&
      n.tag === 'rect' &&
      (a.rx === '24' || a.rx === '23.5') &&
      !a.transform &&
      Math.abs(+a.width + (a.stroke ? 1 : 0) - scale * outline[3]) < 0.02
    ) {
      const inset = a.stroke ? 0.5 : 0
      for (const k of ['x', 'y', 'width', 'height', 'rx', 'ry']) delete a[k]
      n.tag = 'path'
      a.d = contours[outline[6]]
      a.transform = format(
        x + scale * (outline[1] + inset),
        y + scale * (outline[2] + inset),
        (scale * (outline[3] - 2 * inset)) / 84,
      )
      if (a.stroke) a['stroke-width'] = String(round(84 / (outline[3] - 1)))
    } else if (a.stroke && !a['stroke-width'] && !a.transform) a['stroke-width'] = String(round(scale))
  }
  return normalize(serialize(root))
}

function label(node) {
  const raw = node.attrs.id || ''
  const decoded = Buffer.from(raw, 'latin1').toString('utf8')
  return decoded.includes('\uFFFD') ? raw : decoded
}

export function extract(folder) {
  const rows = JSON.parse(readFileSync(join(folder, 'rows.json'), 'utf8'))
  const root = parseXml(readFileSync(join(folder, 'section.svg'), 'utf8'), true)
  const section = root.children.find((n) => n.tag === 'g')
  const library = new Map(
    root.children.find((n) => n.tag === 'defs').children.map((n) => [n.attrs.id, n]),
  )
  const objects = section.children.filter((n) => n.attrs.id)
  // Use the section's exported border, not an assumed viewport origin.
  const coords = section.children[0].attrs.d.match(/-?\d+(?:\.\d+)?/g).map(Number)
  const scale = +root.attrs.width / (25440 + 80)
  const originX = coords[0],
    originY = coords[1] - 2 * scale
  if (Math.abs(originX - 40 * scale) > 0.01 || Math.abs(originY - 862.89 * scale) > 0.01)
    throw Error('Section bounds changed. Verify the export transform before importing.')
  let pos = 0
  const output = join(folder, 'exports')
  mkdirSync(output, { recursive: true })
  const result = rows.map((row, index) => {
    const [, name, type, x, y, w, h, visible, raster] = row
    const match = objects.slice(pos, pos + 3).findIndex((n) => {
      const id = label(n)
      return id === name || (id.startsWith(name + '_') && /^\d+$/.test(id.slice(name.length + 1)))
    })
    if (match < 0) return { index, reason: 'No rendered object' }
    if (match !== 0) throw Error('Unaligned source at ' + index)
    const node = objects[pos++]
    if (!visible || !w || !h || ['TEXT', 'LINE', 'INSTANCE', 'COMPONENT'].includes(type))
      return { index, reason: 'Layout' }
    if (raster) return { index, reason: 'Raster paint' }
    try {
      const svg = convert(node, library, row, scale, x * scale + originX, y * scale + originY)
      const { color, bounds, luminance } = measure(svg)
      writeFileSync(join(output, index + '.svg'), svg)
      return { index, color, bounds, luminance }
    } catch (e) {
      return { index, reason: e.message.slice(0, 96) }
    }
  })
  if (pos !== objects.length) throw Error('Unmatched exported objects')
  writeFileSync(join(folder, 'inventory.json'), JSON.stringify(result, null, 2))
  const counts = {}
  for (const entry of result)
    counts[entry.reason || 'rendered'] = (counts[entry.reason || 'rendered'] || 0) + 1
  return counts
}
if (import.meta.main) console.log(extract(process.argv[2] || '.private'))
