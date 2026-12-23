# Offline design exchange

The local plugin runs in Figma Design without network access. Use it in a working copy of a design document. The public repository does not need the original document or an API credential.

## Install

Create a development plugin in Figma Desktop to obtain a local plugin ID. Pass that ID to the manifest builder. Import the generated manifest from the development plugins menu.

```sh
node tools/plugin.js "$LOCAL_PLUGIN_ID"
```

The builder writes `.private/plugin/manifest.json`, `code.js` and `ui.html`. Regenerate these files after changing the plugin source.

## Add a newly accepted brand

1. Complete domain intake in a private staging checkout. Resolve any pending choice first.
2. Export a bundle with `node src/cli.js design "$BRAND_ID" > .private/bundle.json`. Only accepted web additions are eligible. This prevents a bulk re-import of the original collection.
3. Open the target page, run the plugin and choose **Add bundle…**. Select the local bundle. Only use files created by your trusted checkout. The plugin verifies SVG digests and adds missing frames to the right of existing artwork.
4. Keep generated frame names intact. The name includes the brand, variant and full digest. Replaying the same bundle on the same page skips matching frames. A different digest for an existing brand and variant stops the batch without modifying any existing frame. After a partial failure, retry the same bundle on that page.

## Return a selection

Choose **Export selection** for up to 100 vector objects. The plugin outlines text and reports raster-containing selections as unavailable. Save the private JSON and run the staging command.

```sh
node src/cli.js stage-design .private/selection.json
```

Matching content reports `unchanged`. Fresh artwork is staged by digest under `.private/design/`. A changed generated object reports `conflict`. Review the return visually before assigning a stable variant ID. A design tool can rewrite paths and IDs, so a similar rendering may still require review. No returned file overwrites an approved variant or publishes an asset automatically.

**Section inventory** exports private measurements for one selected section. Pair the resulting `rows.json` with the matching section SVG from the design asset exporter. This is separate from normal selection exchange. Do not distribute original exports, raw node names, inventories or rejected artwork.

## Verification boundary

The automated plugin test uses a simulated scene to check duplicate handling, interruption, retry, collision and raster rejection. The interface can be exercised locally at 344 × 228 with Figma theme tokens. Importing the generated manifest and validating the final appearance on a live Figma Desktop canvas requires a development-plugin session. The release catalog was extracted read-only.
