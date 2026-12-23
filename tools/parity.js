import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { normalize, render } from '../src/svg.js'

// Compare the shared pixel extent. The design renderer rounds fractional
// viewports upward, while the local renderer rounds to the nearest pixel.
const [icon, path] = process.argv.slice(2)
const ref = PNG.sync.read(readFileSync(path))
const image = render(normalize(readFileSync(icon, 'utf8')), Math.max(ref.width, ref.height))
if (Math.abs(ref.width - image.width) > 1 || Math.abs(ref.height - image.height) > 1)
  throw Error('Viewport mismatch')
const pixels = image.pixels,
  bg = ref.data.subarray(0, 3)
let sum = 0,
  total = 0
for (let y = 0; y < Math.min(ref.height, image.height); y++)
  for (let x = 0; x < Math.min(ref.width, image.width); x++) {
    const i = 4 * (y * image.width + x),
      j = 4 * (y * ref.width + x)
    for (let channel = 0; channel < 3; channel++) {
      const actual = pixels[i + channel] + bg[channel] * (1 - pixels[i + 3] / 255)
      sum += Math.abs(actual - ref.data[j + channel])
      total++
    }
  }
console.log(
  JSON.stringify({ width: image.width, height: image.height, meanAbsoluteRgbError: sum / total }),
)
if (sum / total > 3) process.exitCode = 1
