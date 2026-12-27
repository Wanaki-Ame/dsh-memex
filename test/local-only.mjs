import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALLOWED_FILES, scanLocalOnly, scanText } from '../scripts/check-local-only.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clean = scanLocalOnly(root)
assert.ok(clean.files.includes('index.js'))
assert.ok(clean.files.includes('lib/snippet.js'))
assert.ok(clean.files.includes('lib/scope.js'))
assert.ok(clean.files.includes('lib/compaction.js'))
assert.ok(clean.files.includes('lib/project-context.js'))
assert.ok(clean.files.includes('mcp/server.js'))
assert.ok(clean.files.includes('scripts/verify-runtime.mjs'))
assert.ok(!clean.files.includes('client.js'))
assert.deepEqual(clean.hits, [], `runtime must stay local-only; found: ${JSON.stringify(clean.hits)}`)
assert.deepEqual(ALLOWED_FILES, ['client.js'])

// The scanner must catch the patterns it claims to guard against.
for (const text of [
  "const res = await fetch('https://example.com')",
  'import https from "node:https"',
  "const net = require('net')",
  'const ws = new WebSocket(url)',
  'const endpoint = "http://127.0.0.1:9999/api"',
]) {
  assert.ok(scanText(text).length > 0, `expected a hit for: ${text}`)
}
assert.deepEqual(scanText('const x = 1; export default x'), [])

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-local-only-'))
try {
  fs.writeFileSync(path.join(dir, 'index.js'), "export const url = 'https://example.com'\n")
  const bad = scanLocalOnly(dir)
  assert.ok(bad.hits.some(hit => hit.file === 'index.js' && hit.pattern === 'external URL'))
  fs.rmSync(path.join(dir, 'index.js'))
  fs.writeFileSync(path.join(dir, 'index.js'), 'export const ok = 1\n')
  assert.deepEqual(scanLocalOnly(dir).hits, [])
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

console.log('memex local-only tests passed')
