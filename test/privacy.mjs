import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { summarizeAssistantText } from '../lib/util.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-privacy-'))
const config = resolveConfig({
  dataDir: dir,
  workingMaxChars: 200,
  workingMaxSessions: 2,
  workingTtlDays: 1,
})
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)

const summary = summarizeAssistantText('before sk-abcdefghijklmnopqrstuvwx after ghp_abcdefghijklmnopqrstuvwxyz', 200)
assert.ok(!summary.includes('sk-abcdefghijklmnopqrstuvwx'))
assert.ok(!summary.includes('ghp_abcdefghijklmnopqrstuvwxyz'))
assert.ok(summary.includes('[REDACTED]'))
assert.ok(summarizeAssistantText('x'.repeat(500), 100).endsWith('\n[truncated]'))
assert.ok(summarizeAssistantText('x'.repeat(500), 100).length <= 115)

const set = kernel.working({
  action: 'set',
  key_info: 'key sk-abcdefghijklmnopqrstuvwx',
  summary: 'sum ghp_abcdefghijklmnopqrstuvwxyz ' + 'x'.repeat(500),
}, { agent: { session: { id: 's1' } } })
assert.ok(!set.keyInfo.includes('sk-abcdefghijklmnopqrstuvwx'))
assert.ok(set.keyInfo.includes('[REDACTED]'))
assert.ok(!set.summary.includes('ghp_abcdefghijklmnopqrstuvwxyz'))
assert.ok(set.summary.endsWith('\n[truncated]'))
assert.ok(set.summary.length <= 215)
assert.equal(store.getWorking('s1').summary.length, set.summary.length)

// Prune by TTL / count.
store.setWorking('old', { summary: 'old' })
store.setWorking('s2', { summary: 'two' })
store.setWorking('s3', { summary: 'three' })
store.data.working.old.updatedAt = Date.now() - 3 * 86400000
const removed = store.pruneWorking()
assert.ok(removed.includes('old'))
assert.ok(!removed.includes('s2'))
assert.ok(!removed.includes('s3'))

// cleanup reports stale working without deleting.
store.setWorking('stale', { summary: 'stale' })
store.data.working.stale.updatedAt = Date.now() - 3 * 86400000
store.data.working.s2.updatedAt = Date.now()
store.data.working.s3.updatedAt = Date.now()
const cleanup = kernel.cleanup({})
assert.ok(cleanup.candidates.some(candidate => candidate.reason === 'working-stale'))
assert.ok(store.data.working.stale)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex privacy tests passed')
