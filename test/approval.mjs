import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-approval-'))
const logger = { info() {}, warn() {}, error() {} }
const make = (overrides = {}) => {
  const config = resolveConfig({ dataDir: path.join(dir, `${Math.random().toString(16).slice(2)}`), ...overrides })
  const store = new MemexStore(config, logger)
  return { config, store, kernel: new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger) }
}

const arg = make({ profileApproval: 'arg', requireApprovalForProfile: true })
assert.throws(() => arg.kernel.profile({ action: 'append', content: 'profile arg' }), /APPROVAL_REQUIRED/)
assert.equal(arg.kernel.profile({ action: 'append', content: 'profile arg', approved: true }).ok, true)
assert.throws(() => arg.kernel.profile({ action: 'replace', content: 'next', approved: true, expectedVersion: 0 }), /VERSION_CONFLICT/)

const noApproval = make({ profileApproval: 'arg', requireApprovalForProfile: false })
assert.equal(noApproval.kernel.profile({ action: 'append', content: 'no approval needed' }).ok, true)

const host = make({ profileApproval: 'host', requireApprovalForProfile: true })
assert.equal(host.kernel.profile({ action: 'append', content: 'host mode', approved: true }, { agent: { session: { id: 's' } } }).ok, true)
assert.equal(host.store.recentAudit(1)[0].actor, 'session:s')

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex approval tests passed')
