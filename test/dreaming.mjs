import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import {
  applyDreamPlan,
  buildDreamPlan,
  dreamIsDue,
  extractIdfTriggers,
  normalizeContent,
  runDreaming,
} from '../lib/dreaming.js'

assert.equal(normalizeContent('  Hello   WORLD。 '), 'hello world')
assert.equal(normalizeContent('A\n B\tC!'), 'a b c')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-dream-'))
const config = resolveConfig({ dataDir: dir, dreamingAutoEnrich: true, dreamingAutoArchiveStale: false })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined } }, logger)
const nowMs = 1_800_000_000_000
const record = (id, title, content, extra = {}) => ({
  id, layer: 'L2', kind: 'fact', scope: 'global', title, content,
  triggers: [], tags: [], evidence: [], evidenceStatus: 'not_required', source: 'user',
  status: 'active', version: 1, createdAt: nowMs - 10_000, updatedAt: nowMs - 5_000,
  checksum: `sum-${id}`, sensitivity: 'normal', ...extra,
})

const records = [
  record('l2:fact:a', '部署回滚', '回滚部署时执行 rollback.ps1', {
    triggers: ['回滚'], evidenceStatus: 'verified', source: 'distill',
    evidence: [{ sessionId: 'session-s1', turn: 1, step: 1, quote: 'rollback', quoteHash: 'h1' }],
  }),
  record('l2:fact:b', '部署回滚', '回滚部署时执行  rollback.ps1。', { triggers: ['回退'], updatedAt: nowMs - 120 * 86400000 }),
  record('l2:fact:c', '流程说明', '发布审批需要检查发布窗口和 release-ticket 并登记', { updatedAt: nowMs - 4_000 }),
  record('l2:fact:d', '部署回滚', '回滚部署时执行 restore.ps1 并通知发布负责人', { triggers: ['回滚', '通知'] }),
  record('l2:fact:g', '部署回滚', '回滚部署时执行 rollback.ps1 前', { triggers: ['回滚'] }),
  record('l2:fact:e', '旧记录', '这是一条很久以前更新且没有召回的事实内容', { triggers: ['旧'], updatedAt: nowMs - 120 * 86400000 }),
  record('l2:fact:f', '短规则演示', '短规则演示内容，用于提升建议', { triggers: ['演示'], evidenceStatus: 'verified' }),
  record('l2:fact:priv', '私有副本', '回滚部署时执行 rollback.ps1', { sensitivity: 'private' }),
  record('l2:fact:unv', '未校验副本', '回滚部署时执行 rollback.ps1', { evidenceStatus: 'unverified' }),
  record('l2:fact:proj', '项目副本', '回滚部署时执行 rollback.ps1', { scope: 'project:p1' }),
  record('l1:rule:x', '规则', '短规则', { layer: 'L1', kind: 'rule', triggers: ['规则'] }),
]
for (const item of records) store.upsertRecord(item)
const protectedBefore = JSON.stringify(store.activeRecords().filter(item => item.id === 'l2:fact:priv' || item.id === 'l2:fact:unv' || item.id === 'l2:fact:proj'))
for (let index = 0; index < 3; index++) {
  store.recordRecall({
    sessionId: 'session-s1', turn: 1, step: index + 1, items: [{ id: 'l2:fact:f', score: 8, matched: ['演示'], fields: { triggers: 1 }, byField: { triggers: ['演示'] } }],
  })
}
store.recordRecall({
  sessionId: 'session-long-term', turn: 2, step: 1,
  items: [{
    id: 'l2:fact:long', score: 6, matched: ['c:\\users\\ame\\.dsh\\memex\\store.json'],
    fields: { triggers: 1 }, byField: { triggers: ['c:\\users\\ame\\.dsh\\memex\\store.json'], title: [], tags: [], content: [] },
  }],
})
const longLogEntry = store.data.meta.recallLog.find(entry => entry.sessionId === 'session-long-term')
assert.ok(longLogEntry)
for (const term of [...longLogEntry.items[0].matched, ...longLogEntry.items[0].byField.triggers]) {
  assert.ok(term.length <= 32 && !/[\r\n]/.test(term) && !term.includes('[truncated]'))
}

const idf = extractIdfTriggers(store.activeRecords('L2').filter(item => item.id !== 'l2:fact:c'), store.getRecord('l2:fact:c'), { max: 3 })
assert.ok(idf.length >= 1 && idf.length <= 3)
assert.ok(idf.every(item => !/^\d+$/.test(item.term)))
const noisyContent = 'DSH 工具输出 schema 中每个 `type: "object"` 都必须显式声明 additionalProperties；支持嵌套 schema 定义，并在 tool-schema 测试中加静态断言防止回归'
const noisyRecords = [
  record('l2:fact:noisy-a', '记录', noisyContent),
  record('l2:fact:noisy-b', '本机代理', '访问外网走本机代理 127.0.0.1:55567', { triggers: ['外网'] }),
]
const noisyIdf = extractIdfTriggers(noisyRecords, noisyRecords[0], { max: 3 })
assert.ok(noisyIdf.length >= 1 && noisyIdf.length <= 3)
assert.ok(noisyIdf.every(item => !['并在', '测试', '持嵌', '并通', '布负', '先执行'].includes(item.term)))
assert.ok(noisyIdf.some(item => /^[a-z0-9_.-]+$/.test(item.term) && item.term.length >= 7))

const plan = buildDreamPlan({ store, config, nowMs, mode: 'safe', trigger: 'manual' })
assert.equal(plan.mode, 'safe')
const merge = plan.ops.find(op => op.op === 'merge-duplicates')
assert.ok(merge)
assert.equal(merge.canonicalId, 'l2:fact:a')
assert.deepEqual(merge.archiveIds, ['l2:fact:b'])
assert.ok(merge.merged.triggers.includes('回滚') && merge.merged.triggers.includes('回退'))
assert.ok(plan.ops.some(op => op.op === 'enrich-triggers' && op.id === 'l2:fact:c'))
assert.ok(plan.suggestions.some(item => item.op === 'conflict' && item.ids.includes('l2:fact:d')))
assert.ok(plan.suggestions.some(item => item.op === 'stale' && item.ids.includes('l2:fact:e')))
assert.ok(!plan.suggestions.some(item => item.op === 'stale' && item.ids.includes('l2:fact:b')))
assert.ok(!plan.suggestions.some(item => item.op === 'conflict' && item.ids.includes('l2:fact:b')))
assert.ok(plan.suggestions.some(item => item.op === 'promote' && item.ids.includes('l2:fact:f')))
assert.ok(plan.suggestions.some(item => item.op === 'near-duplicate'))
assert.ok(!plan.ops.some(op => op.id === 'l2:fact:priv' || op.id === 'l2:fact:unv' || op.id === 'l2:fact:proj'))

const beforeCount = store.data.meta.dreamLog.length
const dry = runDreaming({ store, kernel, config, dryRun: true, nowMs })
assert.equal(dry.dryRun, true)
assert.ok(dry.planned.length >= 2)
assert.equal(store.data.meta.dreamLog.length, beforeCount)
assert.equal(store.getRecord('l2:fact:b').status, 'active')
assert.equal(store.getRecord('l2:fact:c').triggers.length, 0)

const suggest = runDreaming({ store, kernel, config, mode: 'suggest', dryRun: false, nowMs, trigger: 'manual' })
assert.equal(suggest.mode, 'suggest')
assert.equal(suggest.applied.length, 0)
assert.equal(store.getRecord('l2:fact:b').status, 'active')
assert.equal(store.getRecord('l2:fact:c').triggers.length, 0)
assert.equal(store.data.meta.dreamLog.length, beforeCount + 1)

const run = runDreaming({ store, kernel, config, dryRun: false, nowMs, trigger: 'manual' })
assert.equal(run.ok, true)
assert.equal(run.dryRun, false)
assert.equal(run.applied.some(item => item.op === 'merge-duplicates'), true)
assert.equal(run.applied.some(item => item.op === 'enrich-triggers'), true)
const a = store.getRecord('l2:fact:a')
const b = store.getRecord('l2:fact:b')
const c = store.getRecord('l2:fact:c')
assert.equal(a.content, '回滚部署时执行 rollback.ps1')
assert.equal(a.title, '部署回滚')
assert.equal(a.source, 'distill')
assert.ok(a.triggers.includes('回滚') && a.triggers.includes('回退'))
assert.equal(a.evidence.length, 1)
assert.equal(b.status, 'archived')
assert.equal(b.archivedBy, 'dreaming')
assert.equal(b.mergedInto, 'l2:fact:a')
assert.equal(b.content, '回滚部署时执行  rollback.ps1。')
assert.ok(c.triggers.length >= 1 && c.triggers.length <= 3)
assert.equal(c.content, '发布审批需要检查发布窗口和 release-ticket 并登记')
const protectedAfter = JSON.stringify(store.activeRecords().filter(item => item.id === 'l2:fact:priv' || item.id === 'l2:fact:unv' || item.id === 'l2:fact:proj'))
assert.equal(protectedAfter, protectedBefore)
assert.ok(store.data.audit.some(entry => entry.action === 'dream' && entry.actor === 'plugin:dreaming'))
assert.ok(store.data.meta.dreamLog.some(entry => entry.id === run.runId && entry.applied.length >= 2))
assert.ok((store.metrics().dreams ?? 0) >= 2 && (store.metrics().dreamOps ?? 0) >= 2)

const second = buildDreamPlan({ store, config, nowMs: nowMs + 1000, mode: 'safe', trigger: 'manual' })
assert.equal(second.ops.some(op => op.op === 'merge-duplicates'), false)
assert.equal(second.ops.some(op => op.op === 'enrich-triggers' && op.id === 'l2:fact:c'), false)

// A duplicate that will be auto-archived gets no enrich/stale/conflict ops or
// suggestions in the same plan (its metadata is merged into the canonical).
const dupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-dream-dup-'))
const dupConfig = resolveConfig({ dataDir: dupDir, dreamingAutoEnrich: true, dreamingAutoArchiveStale: false })
const dupStore = new MemexStore(dupConfig, logger)
const dupOld = nowMs - 120 * 86400000
dupStore.upsertRecord(record('l2:fact:dup-x', '重复旧记录', '内容完全相同的旧记录', { triggers: [], updatedAt: dupOld, createdAt: dupOld }))
dupStore.upsertRecord(record('l2:fact:dup-y', '重复旧记录', '内容完全相同的旧记录。', { triggers: [], updatedAt: dupOld, createdAt: dupOld + 1 }))
const dupPlan = buildDreamPlan({ store: dupStore, config: dupConfig, nowMs, mode: 'safe', trigger: 'manual' })
assert.equal(dupPlan.ops.filter(op => op.op === 'merge-duplicates').length, 1)
assert.equal(dupPlan.ops.some(op => op.op === 'enrich-triggers' && (op.id === 'l2:fact:dup-x' || op.id === 'l2:fact:dup-y')), false)
assert.equal(dupPlan.suggestions.some(item => (item.ids ?? []).some(id => id === 'l2:fact:dup-x' || id === 'l2:fact:dup-y')), false)
fs.rmSync(dupDir, { recursive: true, force: true })

// Version conflicts are skipped instead of overwriting.
const conflictRecord = record('l2:fact:conflict', '冲突测试', '冲突测试内容 unique-conflict', { triggers: [] })
store.upsertRecord(conflictRecord)
const conflictPlan = buildDreamPlan({ store, config, nowMs: nowMs + 2000, mode: 'safe', trigger: 'manual' })
const enrichOp = conflictPlan.ops.find(op => op.op === 'enrich-triggers' && op.id === 'l2:fact:conflict')
assert.ok(enrichOp)
const current = store.getRecord('l2:fact:conflict')
store.upsertRecord({ ...current, version: current.version + 1 })
const applyConflict = applyDreamPlan({ store, kernel, config, plan: { ...conflictPlan, ops: [enrichOp] }, nowMs: nowMs + 2000 })
assert.equal(applyConflict.applied.length, 0)
assert.equal(applyConflict.skipped[0].reason, 'VERSION_CONFLICT')
assert.equal(store.getRecord('l2:fact:conflict').triggers.length, 0)

const disabled = runDreaming({ store, kernel, config: { ...config, dreamingEnabled: false }, dryRun: false, nowMs })
assert.equal(disabled.disabled, true)
assert.equal(disabled.applied.length, 0)

const childExec = { agent: { session: { id: 'child-dream', header: { origin: 'subagent' } } } }
assert.throws(() => kernel.dream({ dry_run: false }, childExec), /CHILD_AGENT_WRITE_FORBIDDEN/)
assert.equal(kernel.dream({ dry_run: true }, childExec).dryRun, true)

const meta = { lastDreamAt: nowMs, lastDreamIndexVersion: 5, dreamLog: [{ mode: 'safe' }] }
assert.equal(dreamIsDue({ meta, config, nowMs: nowMs + 1000, indexVersion: 5 }), false)
assert.equal(dreamIsDue({ meta: { ...meta, lastDreamAt: 0 }, config, nowMs, indexVersion: 1 }), true)
assert.equal(dreamIsDue({ meta: { ...meta, lastDreamAt: nowMs - 7 * 3600 * 1000 }, config, nowMs, indexVersion: 6 }), true)
assert.equal(dreamIsDue({ meta, config: { ...config, dreamingEnabled: false }, nowMs, indexVersion: 6 }), false)
assert.equal(dreamIsDue({ meta, config, nowMs, indexVersion: 5, trigger: 'manual' }), true)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex dreaming tests passed')
