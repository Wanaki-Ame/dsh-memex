import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-guards-'))
const gaDir = path.join(dir, 'ga')
fs.mkdirSync(gaDir, { recursive: true })
fs.writeFileSync(path.join(gaDir, 'global_mem_insight.txt'), '- short rule\n')
const config = resolveConfig({ dataDir: path.join(dir, 'data') })
assert.equal(config.profileApproval, 'host')
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const child = { agent: { session: { id: 'child', header: { origin: 'subagent', cwd: dir } } } }
const childDepth = { agent: { session: { id: 'child-depth', header: { delegationDepth: 1, cwd: dir } } } }

for (const exec of [child, childDepth]) {
  assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'x', reason: 'test', evidence: [{ quote: 'x' }] }, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.profile({ action: 'append', content: 'x', reason: 'test', approved: true }, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.clearProfile(exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.working({ action: 'set', key_info: 'x' }, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.project({ action: 'set', content: 'x', path: dir }, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.importGa({ path: gaDir, dry_run: false }, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.exportStore({}, exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
  assert.throws(() => kernel.deleteRecord('no-such', exec), /CHILD_AGENT_WRITE_FORBIDDEN/)
}

// Read-only operations remain available to children.
assert.equal(kernel.working({ action: 'get' }, child).ok, true)
assert.equal(kernel.project({ action: 'get', path: dir }, child).ok, true)
assert.throws(() => kernel.patch(
  { layer: 'L2', kind: 'fact', content: 'spoof', reason: 'test', source: 'user', evidence: [{ quote: 'x' }] },
  { agent: { session: { id: 'parent' } } },
), /SOURCE_FORBIDDEN/)
const badCommit = kernel.commit({
  candidates: [{ layer: 'L2', kind: 'fact', content: 'bad evidence', reason: 'test', evidence: [{}] }],
}, { agent: { session: { id: 'parent' } } })
assert.equal(badCommit.ok, false)
assert.equal(badCommit.results[0].ok, false)
assert.match(badCommit.results[0].error, /EVIDENCE_INVALID/)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex guard tests passed')
