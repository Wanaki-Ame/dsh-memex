import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { containsSecret } from '../lib/util.js'

assert.equal(containsSecret('xoxb-1234567890-abcdef'), true)
assert.equal(containsSecret('glpat-abcdefghijklmnopqrstuvwxyz'), true)
assert.equal(containsSecret('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue123'), true)
assert.equal(containsSecret('sk-abcdefghijklmnopqrstuvwx'), true)
assert.equal(containsSecret('task-management-system'), false)
assert.equal(containsSecret('risk-assessment-framework'), false)
assert.equal(containsSecret('disk-usage-optimization'), false)
assert.equal(containsSecret('normal text without credentials'), false)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-secrets-'))
const config = resolveConfig({ dataDir: dir, auditRetention: 50 })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const base = { layer: 'L2', kind: 'fact', content: 'safe content', reason: 'test', evidence: [{ quote: 'safe' }] }

assert.throws(() => kernel.patch({ ...base, tags: ['xoxb-1234567890-abcdef'] }), /SECRET_DETECTED/)
assert.throws(() => kernel.patch({ ...base, triggers: ['glpat-abcdefghijklmnopqrstuvwxyz'] }), /SECRET_DETECTED/)
assert.throws(() => kernel.patch({ ...base, reason: 'token=abcdef123456' }), /SECRET_DETECTED/)
assert.throws(() => kernel.patch({ ...base, evidence: [{ quote: 'AKIAABCDEFGHIJKLMNOP' }] }), /SECRET_DETECTED/)

const working = kernel.working({ action: 'set', summary: 'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue123' }, { agent: { session: { id: 's' } } })
assert.ok(!working.summary.includes('eyJhbGciOiJIUzI1NiJ9'))
assert.ok(working.summary.includes('[REDACTED]'))

for (let i = 0; i < 60; i++) store.audit({ action: 'test', reason: `record ${i}`, result: 'ok' })
assert.equal(store.data.audit.length, 50)
store.audit({ action: 'leak', reason: 'token=abcdef123456', result: 'ok' })
assert.ok(!JSON.stringify(store.recentAudit(1)).includes('abcdef123456'))

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex secret tests passed')
