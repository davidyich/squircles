# Source inventory and continuous corners

## Measured source

The reviewed logo section contained 1,507 direct objects, including 1,449 frames. Separate UI demonstrations, category glyphs and text lists outside that section were outside the logo inventory. Within the section, 71 objects contained masks, with 887 mask nodes in total. Layer names were checked against rendered artwork. A copied frame name can describe a different service.

| Direct object disposition | Count |
| --- | ---: |
| Retained original vector variants | 1,419 |
| Repeated equivalent exports | 10 |
| Isolated construction fragments | 11 |
| Raster or mixed paints | 24 |
| Labels, layout and helper instances | 38 |
| Empty frames | 3 |
| Empty mark or background without the mark | 2 |
| Total | 1,507 |

The last two unusable marks were IMDb variants. Their exported vector groups were empty. A background-only square was rejected alongside the empty mark. Other verified IMDb artwork remains available. Repeated artwork was compared at a common rendering size and checked against layer geometry. Similar colorways, layouts and language versions remain separate.

There are 790 marks, 301 wordmarks and 328 authored icon variants. Of the 381 identities, 285 already had an authored icon. The remaining 96 use a generated variant with an explicit source reference. Of all 1,515 variants, 522 are monochrome and 993 are color. Locale indicates verified lettering, with `und` for unspecified language. Twenty identities have no dedicated domain mapping. A name or synonym can still resolve them.

## Geometry

- The usual viewport is 100 × 100. A clipped 84 × 84 frame sits at (8, 8), with radius 24 and corner smoothing 0.59. There were 335 frames with this geometry. The inventory also found 15 rectangles at 0.60, sometimes stacked inside the same icon.
- [Both outlines](../src/contours.json) came directly from the design API’s fill geometry. Each corner uses three cubic Bézier segments. The 59% contour leaves the vertical edge at 38.16 units. The 60% contour uses 38.4. Some frame exports reduce these to a rounded rectangle. Extraction restores the measured outline and clips the artwork with it. Existing interior paths and masks keep their own geometry.
- For the 290 frames with a single visible child, the median longer dimension was 58.14 units. The middle half ran from 54.45 to 64.02. Some marks deliberately bleed outside the interior. Original variants keep their own scale, offset, palette, strokes and masks. The authored YouTube and Иви icons retain their distinct silhouettes.
- The `continuous-59-v1` generator centers the visible bounds using a 512-pixel measurement render. It fits a transparent mark proportionally into 58.14 units, chooses a contrasting neutral background and retains the original vector paths. Opaque square tiles with uniform corners use 72 units on their sampled background. Other full-bleed tiles fill 84 units. Both the source viewport and the outer continuous contour are clipped. Measurement pixels are never embedded.
- The bulk SVG renderer flattens section coordinates at limited precision. The importer compensates for scaled strokes and filter lengths, preserves alpha masks and resolves local paint dependencies. Three conic-gradient effects use overlapping vector sectors sampled every two degrees under the original transform and clip. Three detailed icons share a technique of 256 identically masked bands. Their shared outline and all 256 color stops form a single gradient to prevent subpixel seams.

## Rebuilding approved artwork

The public repository contains the normalized artwork and catalog. Rebuilding the pack needs no private source. For a source audit, obtain the matching private section SVG with layer IDs and the section geometry inventory described in [design exchange](design.md). Place these in `.private/section.svg` and `.private/rows.json`. Keep both files out of version control.

```sh
node tools/extract.js
node tools/rebuild.js
npm run check
```

The extractor checks the calibrated section origin and layer order. It reports 1,441 nonempty renders before curation for this revision. The rebuild uses the reviewed catalog as an allowlist, matches original assets by digest and regenerates every derived icon. Unexpected changes stop the rebuild. Missing approved files can be restored. A different section layout or export renderer needs new calibration and review.

## Visual verification

Twelve independent design renders were compared at natural size, including Dodo Pizza, Yandex Pay, Sber, Rocketbank, OpenAI, Dia, OpenRouter, Figma, Gemini, YouTube and two Госуслуги variants. Mean absolute RGB error across the individual comparisons ranged from 0.22 to 1.42 on a 0–255 scale. The comparison uses the reference corner as the background and the shared pixel extent for fractional viewports. The 128 × 47.26 wordmark yielded 47 rows locally and 48 in the reference. Inspect the silhouettes, masks and foreground contrast as well as the score.

```sh
node tools/parity.js icons/dodo/squircle.svg .private/reference.png
```

The script expects the original full-frame PNG with an opaque, uniform canvas background. It exits with a failure above three mean intensity levels or more than one pixel of viewport drift.
