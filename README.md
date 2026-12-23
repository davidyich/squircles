# Squircles

<p>
  <a href="icons/dodo/squircle.svg"><img src="icons/dodo/squircle.svg" width="64" height="64" alt="Dodo Pizza"></a>
  <a href="icons/telegram/squircle.svg"><img src="icons/telegram/squircle.svg" width="64" height="64" alt="Telegram"></a>
  <a href="icons/figma/squircle.svg"><img src="icons/figma/squircle.svg" width="64" height="64" alt="Figma"></a>
  <a href="icons/openai/squircle.svg"><img src="icons/openai/squircle.svg" width="64" height="64" alt="OpenAI"></a>
  <a href="icons/sber/squircle.svg"><img src="icons/sber/squircle.svg" width="64" height="64" alt="Сбер"></a>
  <a href="icons/yandexpay/squircle-ru.svg"><img src="icons/yandexpay/squircle-ru.svg" width="64" height="64" alt="Яндекс Пэй"></a>
  <a href="icons/notion/squircle.svg"><img src="icons/notion/squircle.svg" width="64" height="64" alt="Notion"></a>
  <a href="icons/youtube/squircle.svg"><img src="icons/youtube/squircle.svg" width="64" height="64" alt="YouTube"></a>
  <br>
  <a href="icons/obsidian/squircle.svg"><img src="icons/obsidian/squircle.svg" width="64" height="64" alt="Obsidian"></a>
  <a href="icons/spotify/squircle.svg"><img src="icons/spotify/squircle.svg" width="64" height="64" alt="Spotify"></a>
  <a href="icons/avito/squircle.svg"><img src="icons/avito/squircle.svg" width="64" height="64" alt="Авито"></a>
  <a href="icons/tbank/squircle.svg"><img src="icons/tbank/squircle.svg" width="64" height="64" alt="Т-Банк"></a>
  <a href="icons/gemini/squircle.svg"><img src="icons/gemini/squircle.svg" width="64" height="64" alt="Gemini"></a>
  <a href="icons/github/squircle.svg"><img src="icons/github/squircle.svg" width="64" height="64" alt="GitHub"></a>
  <a href="icons/claude/squircle.svg"><img src="icons/claude/squircle.svg" width="64" height="64" alt="Claude"></a>
  <a href="icons/vk/squircle.svg"><img src="icons/vk/squircle.svg" width="64" height="64" alt="ВКонтакте"></a>
</p>

A collection of vector service logos, localized wordmarks and continuous-corner icons. Use the same SVGs in a local app, a versioned pack or a read-only MCP client.

[Download the SVG pack](https://github.com/davidyich/squircles/releases/download/v1.0.0/squircles-1.0.0.zip) · [Verify the download](https://github.com/davidyich/squircles/releases/download/v1.0.0/squircles-1.0.0.zip.sha256) · [Browse icons](icons/) · [Configure MCP](#local-mcp) · [Figma plugin](docs/design.md)

Version 1.0.0 contains **381 entries and 1,515 SVG variants**. Each entry has a preferred icon. The catalog includes 400 domain mappings, 257 aliases and 301 wordmarks. [Coverage and geometry](docs/geometry.md) explains the source inventory, exceptions and omissions.

## Quick start

Use Node.js 22.18 or later and the locked npm dependencies. Run commands from the repository root.

```sh
npm ci --ignore-scripts
npm test
npm run check
node src/cli.js search 'Ноушен'
node src/cli.js search 'https://pay.yandex.ru/'
node src/cli.js export notion > notion.svg
node src/cli.js export yandexpay wordmark-ru > pay-ru.svg
```

[Catalog data](catalog.json) follows the [v1 schema](schema/catalog.schema.json). Brand IDs and variant IDs are stable. A variant ID is scoped to its brand. A consumer can pin a specific variant or follow the preferred icon.

## Pack and updates

```sh
npm run pack
TRUSTED_SHA256=ffe6511825c64b432ce48206fc2f31577b49d6cf3e2c6a12975aa80b015186fc
node src/cli.js sync dist/squircles-1.0.0.zip "$TRUSTED_SHA256" .private/consumer
node src/cli.js check .private/consumer/1.0.0
```

The build writes a ZIP, a SHA-256 sidecar and release metadata under `dist/`. Obtain the expected archive digest from a trusted release record. The ZIP contains the catalog, schema, manifest and referenced SVG assets only. The manifest pins the catalog digest. Each variant pins its own SVG digest.

The sync command checks the archive and its inventory before activation. It installs an immutable version directory and switches `current.json` atomically. Reinstalling identical data reports `unchanged`. A damaged digest, conflicting snapshot or downgrade leaves the previous pointer intact. Integrators can compare per-variant hashes to refresh only changed resources. Restart long-lived readers when switching snapshots.

## Local MCP

Run `node src/mcp.js` over stdio. Pass the path to an installed version directory as an optional argument. For a client launched from the repository root, use this configuration.

```json
{
  "mcpServers": {
    "squircles": {
      "command": "node",
      "args": ["src/mcp.js"]
    }
  }
}
```

| Tool | Example input | Result |
| --- | --- | --- |
| `search_icons` | `{"query":"notion.so","limit":5}` | Brand matches and preferred IDs |
| `get_brand` | `{"brandId":"yandexpay"}` | All original and generated variants |
| `export_icon` | `{"brandId":"yandexpay","variantId":"wordmark-ru","version":"1.0.0"}` | SVG text, metadata and digest |

Omit `variantId` for the preferred icon. Empty search lists entries using `offset` and `limit`. An unknown version, brand or variant produces a tool error. The server reads a local snapshot and has no ingestion, network or publication tool. [The client test](test/mcp.test.js) exercises the SDK transport.

## Adding artwork

Use the [integration contract](docs/integration.md) for JSON intake, automatic additions and explicit selection. Work in a private staging checkout. Only accepted vectors enter the public catalog. The [offline design exchange](docs/design.md) adds new work on a separate part of the canvas and exports selections for review.

Names and logos identify their respective products and organizations. Inclusion does not imply endorsement or grant trademark rights. Review applicable brand guidelines before redistribution or commercial use.
