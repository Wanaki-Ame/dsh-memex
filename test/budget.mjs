import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-budget-'))
const other = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-other-'))
const config = resolveConfig({
  dataDir: path.join(dir, 'data'),
  l2MaxBytes: 1024,
  projectMaxChars: 200,
})
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const exec = { agent: { session: { id: 's', header: { cwd: dir } } } }

assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'x', reason: 'test', evidence: [{ quote: 'x' }], scope: 'bogus' }), /BAD_SCOPE/)
kernel.patch({ layer: 'L2', kind: 'fact', content: 'a'.repeat(700), reason: 'test', evidence: [{ quote: 'x' }] })
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'doc', content: 'b'.repeat(500), reason: 'test', evidence: [{ quote: 'x' }] }), /L2_LIMIT/)
assert.ok(store.activeRecords('L2').every(record => record.kind === 'fact'))

assert.throws(() => kernel.project({ action: 'get', path: other }, exec), /PROJECT_PATH_FORBIDDEN/)
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'x', reason: 'test', source: 'user', scope: 'project:other' }, exec, { trustedSource: 'user' }), /BAD_SCOPE/)
assert.throws(() => kernel.patch({ layer: 'project', kind: 'project', content: 'x', reason: 'test', source: 'user', scope: 'project:any' }, exec, { trustedSource: 'user' }), /PROJECT_LAYER_FORBIDDEN/)
assert.throws(() => kernel.project({ action: 'set', content: 'c'.repeat(201), path: dir }, exec), /PROJECT_LIMIT/)
const set = kernel.project({ action: 'set', content: 'project memory v1', path: dir }, exec)
assert.equal(set.ok, true)
assert.equal(set.version, 1)
const got = kernel.project({ action: 'get', path: dir }, exec)
assert.equal(got.version, 1)
assert.throws(() => kernel.project({ action: 'set', content: 'stale', path: dir, expectedVersion: 0 }, exec), /VERSION_CONFLICT/)
const cleared = kernel.project({ action: 'clear', path: dir, expectedVersion: 1 }, exec)
assert.equal(cleared.ok, true)
assert.equal(kernel.project({ action: 'get', path: dir }, exec).content, '')
assert.equal(store.getRecord(set.memoryId).status, 'archived')
assert.equal(kernel.search({ query: 'project memory v1' }).results.length, 0)
assert.throws(() => kernel.patch({ id: set.memoryId, layer: 'project', kind: 'project', content: 'revive', reason: 'test', source: 'user' }, exec, { trustedSource: 'user', allowProject: true }), /ARCHIVED_RECORD/)

fs.rmSync(dir, { recursive: true, force: true })
fs.rmSync(other, { recursive: true, force: true })
console.log('memex budget tests passed')
