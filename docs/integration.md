# Consumer contract v1

Read `catalog.json` at the pack root and validate against [the schema](../schema/catalog.schema.json). Resolve paths from that root. Treat brand IDs and per-brand variant IDs as opaque, persistent strings. Store both when pinning artwork. A missing pinned variant is an error. Without a pin, follow `preferred` to a squircle. Match exact normalized domains before text search. `und` means no verified language. A monochrome mark can be white. Keep its native paint unless the caller explicitly requests a tint.

```js
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const catalog = JSON.parse(await readFile('catalog.json', 'utf8'))
if (catalog.schemaVersion !== 1) throw Error('Unsupported schema')
const brand = catalog.brands.find(b => b.domains.includes('notion.so'))
const icon = brand.variants.find(v => v.id === brand.preferred)
const bytes = await readFile(icon.path)
if (createHash('sha256').update(bytes).digest('hex') !== icon.sha256) throw Error('Corrupt icon')
```

Use a private staging checkout for additions. Run `node src/cli.js intake` from its root with one JSON object on stdin. Read one JSON response on stdout per invocation ([schema](../schema/intake.schema.json)). Never forward raw user input as command arguments. The CLI makes no remote writes.

```json
{"url":"https://www.notion.so/"}
```

An unambiguous new vector is added automatically. `added` and `unchanged` include `brandId`. For `pending`, display the sanitized SVGs in `candidates` as isolated images, persist the selected candidate ID privately and repeat the same request with `"choice":"<candidate SHA-256>"`. Never choose by array index. A stale choice or conflicting art produces `conflict`. A repeated successful request keeps its choice. No pending artwork belongs in a pack. `missing` means no eligible artwork, `retry` denotes transient failure, and `rejected` indicates invalid input. Keep last known good records on failure.

Synchronize by catalog version and SHA-256, then by individual asset hashes. Check the trusted release digest before extracting an archive, validate the staged directory and replace local snapshots atomically. Retain the prior snapshot for rollback. Treat SVG paths as data, never executable markup. Do not pass private review data to public clients.

## Intake details

```sh
printf '%s\n' '{"url":"notion.so"}' | node src/cli.js intake
```

The existing catalog returns `{"schemaVersion":1,"status":"unchanged","domain":"notion.so","brandId":"notion"}`. A new addition increments the patch version and writes immutable artifacts before atomically replacing the catalog. A changed source can be probed using the optional boolean `refresh`. A difference from accepted artwork yields `conflict` and leaves the previously selected variant intact.

The intake reduces input to a normalized host. It discards user paths, query strings and fragments before requesting the HTTPS home page. It reads icon links, logo metadata, matching logo images and inline vectors. Site labels and the registrable domain limit matches to the requested service. Partner images are excluded. The scanner stays within the public site, checks every redirect and DNS answer, pins the selected IP and sends no cookies or credentials. The scanner allows at most twelve HTTPS requests, three redirects per request chain, 512,000 bytes per response, eight candidate vectors and an 18-second network deadline. Unsupported styles, embedded images, unsafe elements and empty renders are excluded. A site that needs a login, client-side rendering or an external asset host can return `missing`.

Candidates are compared by rendered appearance. A single mark can carry additional wordmark variants. Multiple competing marks require selection. Keep the original pending snapshot under `.private/intake/` until the choice is resolved. The response contains only the public domain and the normalized options. Use each candidate's full SHA-256 as its ID. A successful choice consumes its pending file. Replaying the accepted request is safe. A catalog change during discovery can return `retry`. Recover an interrupted write by retrying after the writer exits. If the process was terminated while holding `.private/intake/write.lock`, verify no writer is active before removing that specific stale lock.

## Provenance and release verification

The `source` object distinguishes `design`, `web` and `generated`. A web variant retains its public source domain. A generated variant names the source variant and recipe. Domain and digest allow origin and byte checks without publishing intake URLs, design file identifiers or review data. A new host initially uses the normalized domain for its display name. Curate its display name, aliases and description before release if needed.

The reference archive for version 1.0.0 is 2,396,168 bytes. Its SHA-256 is `ffe6511825c64b432ce48206fc2f31577b49d6cf3e2c6a12975aa80b015186fc`. Match this value against the ZIP itself when installing that revision.
