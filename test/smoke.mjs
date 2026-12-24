import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { summarizeAssistantText } from '../lib/util.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-smoke-'))
const config = resolveConfig({ dataDir: dir, l1MaxChars: 3000, l1MaxGrowth: 20, requireEvidence: true, requireApprovalForProfile: true, profileApproval: 'arg' })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const ctx = { tools: { get: (name) => name === 'known_tool' } }
const kernel = new MemexKernel(store, config, ctx, logger)

assert.equal(kernel.status().ok, true)
assert.equal(kernel.status().counts.L1, 0)
assert.equal(
  summarizeAssistantText('# 标题\n\n- **加粗**\n- 列表'),
  '# 标题\n\n- **加粗**\n- 列表',
)

// L1 rule creation (user source does not require evidence)
const l1 = kernel.patch({ layer: 'L1', kind: 'rule', content: 'prefer tool evidence', reason: 'test', source: 'user' }, undefined, { trustedSource: 'user' })
assert.equal(l1.ok, true)
assert.equal(store.getRecord(l1.id).layer, 'L1')

// L1 growth guard
assert.throws(() => kernel.patch({ layer: 'L1', kind: 'rule', content: 'x'.repeat(40), reason: 'too long', source: 'user' }, undefined, { trustedSource: 'user' }), /L1_GROWTH/)
assert.throws(() => kernel.patch({ id: l1.id, layer: 'L1', kind: 'rule', content: 'a much longer replacement rule', reason: 'overwrite', source: 'user' }, undefined, { trustedSource: 'user' }), /L1_OVERWRITE/)

// L2 evidence requirement
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'proxy port 55567', reason: 'env' }), /EVIDENCE_REQUIRED/)
const l2 = kernel.patch({ layer: 'L2', kind: 'fact', content: 'proxy port 55567', reason: 'env', evidence: [{ sessionId: 's1', turn: 2, step: 1, quote: 'proxy 55567' }] })
assert.equal(l2.ok, true)
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'spoof', reason: 'spoof', source: 'user', evidence: [{ quote: 'x' }] }), /SOURCE_FORBIDDEN/)
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'bad evidence', reason: 'bad', evidence: [{}] }), /EVIDENCE_INVALID/)
assert.throws(() => kernel.patch({ layer: 'L2', kind: 'fact', content: 'bad evidence 2', reason: 'bad', evidence: [{ quote: '   ' }] }), /EVIDENCE_INVALID/)
assert.throws(() => kernel.patch({ id: 'missing-record', layer: 'L2', kind: 'fact', content: 'missing', reason: 'test', source: 'user' }, undefined, { trustedSource: 'user' }), /NOT_FOUND/)
assert.throws(() => kernel.patch({ id: l2.id, layer: 'L1', kind: 'rule', content: 'reclass', reason: 'test', source: 'user' }, undefined, { trustedSource: 'user' }), /IMMUTABLE_LAYER/)
assert.throws(() => kernel.patch({ id: l2.id, layer: 'L2', kind: 'doc', content: 'rekind', reason: 'test', source: 'user' }, undefined, { trustedSource: 'user' }), /IMMUTABLE_KIND/)
assert.throws(() => kernel.patch({ id: l2.id, layer: 'L2', kind: 'fact', scope: 'project:x', content: 'rescope', reason: 'test', source: 'user' }, undefined, { trustedSource: 'user' }), /IMMUTABLE_SCOPE/)
assert.throws(() => kernel.patch({ id: l1.id, layer: 'L1', kind: 'rule', new_text: 'a much longer replacement rule', reason: 'new text', source: 'user' }, undefined, { trustedSource: 'user' }), /L1_OVERWRITE/)

// L3 SOP and tool_ref
const sop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'step one\nstep two', reason: 'reuse', evidence: [{ quote: 'tool result' }] })
assert.equal(sop.ok, true)
assert.throws(() => kernel.patch({ layer: 'L3', kind: 'tool_ref', content: 'missing_tool', reason: 'tool', evidence: [{ quote: 'x' }] }), /TOOL_NOT_FOUND/)
const toolRef = kernel.patch({ layer: 'L3', kind: 'tool_ref', content: 'known_tool', reason: 'tool', evidence: [{ quote: 'x' }] })
assert.equal(toolRef.ok, true)

// Profile approval and budget
assert.throws(() => kernel.profile({ action: 'append', content: 'likes concise answers' }), /APPROVAL_REQUIRED/)
const profile = kernel.profile({ action: 'append', content: 'likes concise answers', reason: 'user said so', approved: true })
assert.equal(profile.ok, true)
assert.match(store.renderProfile(), /likes concise answers/)

// Secret scan
assert.throws(() => kernel.profile({ action: 'append', content: 'sk-abcdefghijklmnopqrstuvwx', reason: 'bad', approved: true }), /SECRET_DETECTED/)

// Working state
const w = kernel.working({ action: 'set', key_info: 'current task', summary: 'did a step' }, { agent: { session: { id: 's1' } } })
assert.equal(w.keyInfo, 'current task')
store.markDirty('s1')
assert.equal(store.getWorking('s1').dirty, true)
store.markHintShown('s1')
assert.equal(store.getWorking('s1').dirty, false)
assert.equal(store.getWorking('s1').hintShown, true)

// Search and read
assert.ok(kernel.search({ query: 'proxy' }).results.length >= 1)
assert.ok(kernel.read({ id: l2.id }).content.includes('55567'))

// Dry run does not write
const dry = kernel.patch({ layer: 'L2', kind: 'fact', content: 'dry run fact', reason: 'test', evidence: [{ quote: 'x' }], dry_run: true })
assert.equal(dry.dryRun, true)
assert.ok(!store.getRecord(dry.id))

// Child agent write is denied
assert.throws(() => kernel.patch(
  { layer: 'L2', kind: 'fact', content: 'child fact', reason: 'test', source: 'user' },
  { agent: { session: { id: 'child', header: { origin: 'subagent' } } } },
), /CHILD_AGENT_WRITE_FORBIDDEN/)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex smoke tests passed')
