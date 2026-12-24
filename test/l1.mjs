import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-l1-'))
const config = resolveConfig({ dataDir: dir, l1MaxChars: 200, l1MaxGrowth: 20 })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const user = { trustedSource: 'user' }

const first = kernel.patch({ layer: 'L1', kind: 'rule', content: 'a'.repeat(15), reason: 'test', source: 'user' }, undefined, user)
assert.equal(first.ok, true)
assert.throws(
  () => kernel.patch({ layer: 'L1', kind: 'rule', content: 'b'.repeat(18), reason: 'test', source: 'user' }, undefined, user),
  /L1_GROWTH/,
)
assert.ok(store.renderIndex({ includeMeta: false, clipText: false }).text.length <= 200)

let limited = false
for (let i = 0; i < 20; i++) {
  try {
    kernel.patch({ layer: 'L1', kind: 'rule', content: `r${i}`.padEnd(15, 'x'), reason: 'test', source: 'user' }, undefined, user)
  } catch (error) {
    if (/L1_LIMIT/.test(error.message)) {
      limited = true
      break
    }
    throw error
  }
}
assert.equal(limited, true)
assert.ok(store.renderIndex({ includeMeta: false, clipText: false }).text.length <= 200)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex L1 projection tests passed')
