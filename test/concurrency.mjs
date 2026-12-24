import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-concurrency-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const storeA = new MemexStore(config, logger)
const storeB = new MemexStore(config, logger)
const ctx = { tools: { get: () => undefined }, get: () => undefined }
const kernelA = new MemexKernel(storeA, config, ctx, logger)
const kernelB = new MemexKernel(storeB, config, ctx, logger)

const a = kernelA.patch({ layer: 'L2', kind: 'fact', content: 'from A', reason: 'test', evidence: [{ quote: 'A' }] })
const b = kernelB.patch({ layer: 'L2', kind: 'fact', content: 'from B', reason: 'test', evidence: [{ quote: 'B' }] })
assert.equal(a.ok, true)
assert.equal(b.ok, true)

// Alternating writes must not lose the other instance's records.
const fromA = kernelA.search({ query: 'from' })
assert.ok(fromA.results.some(result => result.id === a.id))
assert.ok(fromA.results.some(result => result.id === b.id))
const fromB = kernelB.read({ id: a.id })
assert.match(fromB.content, /from A/)

// Reads and searches must not rewrite the store file.
const file = path.join(dir, 'store.json')
const before = fs.statSync(file)
kernelA.read({ id: b.id })
kernelA.search({ query: 'B' })
const afterRead = fs.statSync(file)
assert.equal(afterRead.mtimeMs, before.mtimeMs)
assert.equal(afterRead.size, before.size)

// Buffered metrics flush on a later explicit flush.
const metricsBefore = kernelA.metrics().metrics
assert.ok(metricsBefore.reads >= 1)
storeA.flushMetrics()
const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'))
assert.ok(onDisk.meta.metrics.searches >= 1)

// A read from a stale instance picks up the latest disk state.
const storeC = new MemexStore(config, logger)
const c = kernelB.patch({ layer: 'L2', kind: 'fact', content: 'unique-c-record', reason: 'test', evidence: [{ quote: 'C' }] })
const fresh = storeC.search('unique-c-record')
assert.equal(fresh.length, 1)
assert.equal(fresh[0].id, c.id)

// A dead process's lock file must not block a writer.
fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: 999999, token: 'dead', at: Date.now() }), 'utf8')
const afterDeadLock = kernelA.patch({ layer: 'L2', kind: 'fact', content: 'after-dead-lock', reason: 'test', evidence: [{ quote: 'lock' }] })
assert.equal(afterDeadLock.ok, true)

// Profile expectedVersion is checked against the latest disk state.
const storeD = new MemexStore(config, logger)
const kernelD = new MemexKernel(storeD, config, ctx, logger)
const versionBefore = kernelD.profile({ action: 'get' }).version
kernelA.profile({ action: 'append', content: 'profile from A', approved: true })
assert.throws(
  () => kernelD.profile({ action: 'append', content: 'stale profile', expectedVersion: versionBefore, approved: true }),
  /VERSION_CONFLICT/,
)

const casRecord = kernelA.patch({ layer: 'L2', kind: 'fact', content: 'cas base', reason: 'test', evidence: [{ quote: 'cas' }] })
const storeE = new MemexStore(config, logger)
const kernelE = new MemexKernel(storeE, config, ctx, logger)
kernelA.patch({ id: casRecord.id, layer: 'L2', kind: 'fact', content: 'cas updated', reason: 'test', evidence: [{ quote: 'cas' }] })
assert.throws(
  () => kernelE.patch({ id: casRecord.id, layer: 'L2', kind: 'fact', content: 'cas stale', reason: 'test', evidence: [{ quote: 'cas' }], expectedVersion: 1 }),
  /VERSION_CONFLICT/,
)

// Recall/dream logs from two instances merge as a union and keep the newest entries.
storeA.recordRecall({ sessionId: 'sess-a', turn: 1, items: [{ id: 'l2:fact:a', score: 6, matched: ['a'] }] })
storeB.recordRecall({ sessionId: 'sess-b', turn: 2, items: [{ id: 'l2:fact:b', score: 5, matched: ['b'] }] })
const storeF = new MemexStore(config, logger)
const mergedRecall = storeF.getRecallLog({ limit: 100 })
assert.equal(mergedRecall.total >= 2, true)
assert.ok(mergedRecall.entries.some(entry => entry.sessionId === 'sess-a'))
assert.ok(mergedRecall.entries.some(entry => entry.sessionId === 'sess-b'))
storeA.recordDream({ id: 'd-test-a', ts: Date.now(), trigger: 'manual', mode: 'safe', dryRun: false, basis: { indexVersion: 1 }, applied: [], suggestions: [], skipped: [], summary: 'a' })
storeB.recordDream({ id: 'd-test-b', ts: Date.now() + 1, trigger: 'manual', mode: 'safe', dryRun: false, basis: { indexVersion: 1 }, applied: [], suggestions: [], skipped: [], summary: 'b' })
const storeG = new MemexStore(config, logger)
const mergedDreams = storeG.getDreamLog({ limit: 100 })
assert.equal(mergedDreams.total >= 2, true)
assert.ok(mergedDreams.entries.some(entry => entry.id === 'd-test-a'))
assert.ok(mergedDreams.entries.some(entry => entry.id === 'd-test-b'))

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex concurrency tests passed')
