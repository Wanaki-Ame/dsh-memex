import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { autoRecall } from '../lib/recall.js'
import { MemexStore } from '../lib/store.js'

const logger = { info() {}, warn() {}, error() {} }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-trace-'))
const config = resolveConfig({ dataDir: dir, recallTraceMaxBytes: 64 * 1024 })
const store = new MemexStore(config, logger)
const traceFile = path.join(dir, 'recall-trace.jsonl')
assert.equal(config.recallTraceEnabled, true)
assert.equal(config.recallTraceMaxBytes, 64 * 1024)

const secret = 'sk-abcdefghijklmnopqrstuvwxyz0123456789'
const longTerm = `x${'y'.repeat(120)}`
const entry = store.recordRecallTrace({
  outcome: 'injected',
  injected: true,
  sessionId: 'session-abcdef',
  turn: 3,
  step: 2,
  child: true,
  threshold: { minScore: 3, maxItems: 3, maxPerTurn: 2, maxChars: 800, contextChars: 2000 },
  terms: {
    user: [`访问 ${secret}`, longTerm],
    working: ['回滚'],
    priority: ['回滚'],
  },
  candidates: [{
    id: 'l2:fact:a',
    priorityScore: 6,
    priorityMatched: ['回滚'],
    priorityFields: { triggers: 1 },
    priorityByField: { triggers: ['回滚'], title: [], tags: [], content: [] },
    score: 8,
    matched: ['回滚', '外网'],
    fields: { triggers: 1, content: 2 },
    byField: { triggers: ['回滚'], title: [], tags: [], content: ['外网'] },
    selected: true,
  }],
  injectedIds: ['l2:fact:a'],
  turnInjectedBefore: [],
  turnInjectedAfter: ['l2:fact:a'],
  turnRecallCountBefore: 0,
  turnRecallCountAfter: 1,
  truncated: false,
})
assert.ok(entry.id.startsWith('rt-'))
assert.ok(fs.existsSync(traceFile))
const readLines = () => fs.readFileSync(traceFile, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line))
const lines = readLines()
assert.equal(lines.length, 1)
const saved = lines[0]
assert.equal(saved.v, 1)
assert.equal(saved.id, entry.id)
assert.equal(saved.outcome, 'injected')
assert.equal(saved.injected, true)
assert.equal(saved.child, true)
assert.equal(saved.turn, 3)
assert.equal(saved.step, 2)
assert.equal(saved.threshold.minScore, 3)
assert.equal(saved.candidates[0].id, 'l2:fact:a')
assert.equal(saved.candidates[0].selected, true)
assert.equal(saved.candidates[0].priorityScore, 6)
assert.equal(saved.candidates[0].score, 8)
assert.ok(saved.terms.user.some(term => term.includes('[REDACTED]')))
assert.ok(saved.terms.user.every(term => term.length <= 48))
assert.ok(!JSON.stringify(saved).includes(secret))
assert.ok(!JSON.stringify(saved).includes('y'.repeat(100)))
assert.ok(!('content' in saved) && !('message' in saved) && !('title' in saved))

// meta.recallLog entries also persist the related terms + threshold, bounded
// and redacted like the rest of the log.
const recall = store.recordRecall({
  sessionId: 'session-abcdef',
  turn: 3,
  step: 2,
  items: [{
    id: 'l2:fact:a',
    score: 8,
    matched: ['回滚'],
    fields: { triggers: 1 },
    byField: { triggers: ['回滚'], title: [], tags: [], content: [] },
  }],
  priorityTerms: ['回滚', secret],
  minScore: 3,
})
assert.equal(recall.minScore, 3)
assert.equal(recall.priorityTerms.length, 2)
assert.ok(!JSON.stringify(recall).includes(secret))
assert.ok(recall.priorityTerms.every(term => term.length <= 48))

// Below-threshold decisions are stored only in the trace file.
const below = store.recordRecallTrace({
  outcome: 'below_threshold',
  injected: false,
  sessionId: 'session-abcdef',
  turn: 4,
  step: 0,
  threshold: { minScore: 3 },
  terms: { user: ['外网'], priority: ['外网'] },
  candidates: [{
    id: 'l2:fact:b',
    priorityScore: 2,
    priorityMatched: ['外网'],
    priorityByField: { triggers: [], title: [], tags: [], content: ['外网'] },
    score: 2,
    matched: ['外网'],
    byField: { triggers: [], title: [], tags: [], content: ['外网'] },
  }],
})
assert.ok(below)
const afterBelow = readLines()
assert.equal(afterBelow.length, 2)
assert.equal(afterBelow[1].outcome, 'below_threshold')
assert.equal(afterBelow[1].injected, false)
assert.equal(afterBelow[1].candidates[0].priorityScore, 2)

// Oversized trace files rotate to recall-trace.jsonl.1 before appending.
fs.writeFileSync(traceFile, 'x'.repeat(70 * 1024))
store.recordRecallTrace({ outcome: 'below_threshold', injected: false, sessionId: 's', turn: 1, step: 0 })
assert.ok(fs.existsSync(`${traceFile}.1`))
assert.equal(fs.readFileSync(`${traceFile}.1`, 'utf8').length, 70 * 1024)
assert.equal(readLines().length, 1)

// Disabled trace writes nothing.
const offDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-trace-off-'))
const offStore = new MemexStore(resolveConfig({ dataDir: offDir, recallTraceEnabled: false }), logger)
assert.equal(offStore.recordRecallTrace({ outcome: 'injected' }), null)
assert.equal(fs.existsSync(path.join(offDir, 'recall-trace.jsonl')), false)

// End-to-end: autoRecall writes both meta.recallLog (related request terms +
// threshold) and the append-only trace row for an injected recall.
const e2eDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-trace-e2e-'))
const e2eConfig = resolveConfig({ dataDir: e2eDir })
const e2eStore = new MemexStore(e2eConfig, logger)
e2eStore.upsertRecord({
  id: 'l2:fact:e2e', layer: 'L2', kind: 'fact', scope: 'global',
  title: '回滚流程', content: '回滚部署时执行 rollback.ps1', triggers: ['回滚'], tags: [],
  evidence: [], evidenceStatus: 'not_required', source: 'user', status: 'active', version: 1,
  createdAt: 1, updatedAt: 2, checksum: 'sum-e2e', sensitivity: 'normal',
})
const e2eDecision = { messages: [{ role: 'user', content: [{ type: 'text', text: '现在需要立即回滚部署' }] }] }
const e2eRecall = autoRecall({
  store: e2eStore, config: e2eConfig, session: { id: 'session-e2e', snapshotEvents: () => [] },
  working: { reminder: { currentTurn: 1 } }, decision: e2eDecision,
})
assert.ok(e2eRecall.notice && e2eRecall.notice.ids.includes('l2:fact:e2e'))
const e2eTrace = fs.readFileSync(path.join(e2eDir, 'recall-trace.jsonl'), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line))
assert.equal(e2eTrace.length, 1)
assert.equal(e2eTrace[0].outcome, 'injected')
assert.equal(e2eTrace[0].injected, true)
assert.equal(e2eTrace[0].candidates[0].id, 'l2:fact:e2e')
assert.equal(e2eTrace[0].candidates[0].selected, true)
assert.ok(e2eTrace[0].terms.user.includes('回滚'))
assert.equal(e2eTrace[0].threshold.minScore, 3)
assert.equal(e2eStore.getRecallLog({ limit: 10 }).entries[0].minScore, 3)
assert.ok(e2eStore.getRecallLog({ limit: 10 }).entries[0].priorityTerms.includes('回滚'))
assert.equal(e2eStore.data.meta.metrics.recalls, 1)
fs.rmSync(e2eDir, { recursive: true, force: true })

fs.rmSync(dir, { recursive: true, force: true })
fs.rmSync(offDir, { recursive: true, force: true })
console.log('memex recall trace tests passed')
