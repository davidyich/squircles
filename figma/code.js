figma.showUI(__html__, { width: 344, height: 228, themeColors: true })
let busy = false

function raster(node) {
  const paints = [...(Array.isArray(node.fills) ? node.fills : []), ...(node.strokes || [])]
  return paints.some((p) => p.visible !== false && ['IMAGE', 'VIDEO'].includes(p.type))
}

async function selection() {
  const nodes = figma.currentPage.selection
  if (!nodes.length || nodes.length > 100) throw Error('Select 1 to 100 vector objects and try again.')
  const items = []
  for (const node of nodes) {
    try {
      if (raster(node) || ('findOne' in node && node.findOne(raster))) throw Error('Raster')
      const svg = await node.exportAsync({
        format: 'SVG_STRING',
        svgOutlineText: true,
        svgIdAttribute: false,
        contentsOnly: true,
      })
      items.push({ name: node.name, svg })
    } catch {
      items.push({ error: 'Unavailable or raster content' })
    }
  }
  return { schemaVersion: 1, items }
}

// Return geometry only. The matching section SVG is downloaded separately.
function inventory() {
  const selected = figma.currentPage.selection
  const section = selected[0]
  if (selected.length !== 1 || section.type !== 'SECTION')
    throw Error('Select one logo section and retry.')
  return section.children.map((n) => {
    const nodes = [n],
      corners = []
    let images = 0,
      masks = 0
    for (let i = 0; i < nodes.length; i++) {
      const c = nodes[i]
      if ('children' in c) nodes.push(...c.children.filter((x) => x.visible))
      if (c.isMask) masks++
      if (raster(c)) images++
      if (
        'cornerSmoothing' in c &&
        c.cornerSmoothing > 0 &&
        typeof c.cornerRadius === 'number' &&
        c.cornerRadius > 0
      ) {
        const box = c.absoluteBoundingBox,
          base = n.absoluteBoundingBox
        if (!box || !base) continue
        const children = 'children' in c ? c.children : []
        corners.push([
          c.type[0],
          box.x - base.x,
          box.y - base.y,
          box.width,
          box.height,
          c.cornerRadius,
          Math.round(c.cornerSmoothing * 100),
          c.clipsContent ? 1 : 0,
          c.isMask ? 1 : 0,
          children
            .filter((z) => z.visible)
            .map((z) => [z.x, z.y, z.width, z.height].map((v) => Math.round(v * 100) / 100)),
        ])
      }
    }
    return [
      n.id,
      n.name,
      n.type,
      n.x,
      n.y,
      n.width,
      n.height,
      +n.visible,
      images,
      masks,
      corners,
      n.rotation,
    ]
  })
}

function append(bundle) {
  const page = figma.currentPage
  const created = [],
    skipped = [],
    conflicts = []
  let edge = page.children.reduce((x, n) => Math.max(x, n.x + n.width), 0) + 120
  const prefixes = new Set()
  const pending = []
  for (const item of bundle.items) {
    const prefix = 'Squircles / ' + bundle.brandId + ' / ' + item.id + ' / '
    if (prefixes.has(prefix)) throw Error('Duplicate entry in bundle.')
    prefixes.add(prefix)
    const name = prefix + item.sha256
    const existing = page.findAll((n) => n.name.startsWith(prefix))
    if (existing.length === 1 && existing[0].name === name) skipped.push(existing[0].id)
    else if (existing.length) conflicts.push(item.id)
    else pending.push({ name, svg: item.svg })
  }
  if (!conflicts.length)
    for (const item of pending) {
      const node = figma.createNodeFromSvg(item.svg)
      node.name = item.name
      node.x = edge
      node.y = 0
      edge += node.width + 40
      created.push(node.id)
    }
  return { created, skipped, conflicts }
}

figma.ui.onmessage = async (message) => {
  if (busy) return
  busy = true
  try {
    if (message.type === 'export')
      figma.ui.postMessage({ file: 'selection.json', data: await selection() })
    else if (message.type === 'inventory') figma.ui.postMessage({ file: 'rows.json', data: inventory() })
    else if (message.type === 'import') figma.ui.postMessage({ result: append(message.bundle) })
  } catch (e) {
    figma.ui.postMessage({ error: e.message || 'Unable to finish. Check the selection and retry.' })
  } finally {
    busy = false
  }
}
