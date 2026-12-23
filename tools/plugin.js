import { readFileSync } from 'node:fs'
import { atomicWrite, json } from '../src/catalog.js'
import template from '../figma/manifest.template.json' with { type: 'json' }

const id = process.argv[2]
if (!/^\d{10,25}$/.test(id || '')) throw Error('Pass the local development plugin ID assigned by Figma')
for (const file of ['code.js', 'ui.html'])
  atomicWrite('.private/plugin/' + file, readFileSync('figma/' + file))
atomicWrite('.private/plugin/manifest.json', json({ ...template, id }))
console.log('Import .private/plugin/manifest.json in Figma Desktop')
