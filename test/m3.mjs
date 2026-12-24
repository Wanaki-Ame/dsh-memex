import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-m3-'))
const config = resolveConfig({ dataDir: dir, requireEvidence: true, requireApprovalForProfile: true })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const ctx = { tools: { get: (name) => name === 'known_tool' }, get: () => undefined }
const kernel = new MemexKernel(store, config, ctx, logger)

const events = [
  { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' } },
  { type: 'tool/result', data: { turn: 1, step: 1, message: { role: 'tool', content: [{ type: 'text', text: 'ok' }] } } },
  { type: 'assistant/message', data: { turn: 1, step: 2, message: { role: 'assistant', content: [{ type: 'text', text: 'Rule: use memex first\nFact: proxy is 55567\nSOP: step one\nConclusion: keep tests small' }] } } },
  { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
]
const session = { id: 'sess-test', header: { cwd: dir }, snapshotEvents: () => events }
const exec = { agent: { session } }

const distilled = kernel.distill({ max_candidates: 8 }, exec)
assert.equal(distilled.ok, true)
assert.equal(distilled.candidates.length, 4)
assert.equal(distilled.candidates[0].layer, 'L1')
assert.equal(distilled.candidates[0].content, 'use memex first')
assert.equal(distilled.candidates[1].layer, 'L2')
assert.equal(distilled.candidates[2].layer, 'L3')
assert.equal(distilled.candidates[3].layer, 'L2')
assert.ok(distilled.candidates.every(c => c.evidence.length === 1 && c.evidence[0].sessionId === 'sess-test'))
assert.equal(store.getWorking('sess-test').dirty, true)
assert.equal(store.getWorking('sess-test').hintShown, false)

const committed = kernel.commit({ candidates: distilled.candidates }, exec)
assert.equal(committed.ok, true)
assert.equal(committed.results.filter(r => r.ok).length, 4)
assert.equal(store.getWorking('sess-test').dirty, false)
assert.ok(store.renderIndex().text.includes('use memex first'))
assert.ok(kernel.search({ query: 'proxy' }).results.some(r => r.content === undefined && r.snippet.includes('55567')))

const project = kernel.project({ action: 'set', content: 'project rule', path: dir }, exec)
assert.equal(project.ok, true)
assert.equal(project.memoryId.startsWith('project:project:'), true)
const gotProject = kernel.project({ action: 'get', path: dir }, exec)
assert.equal(gotProject.content, 'project rule')
assert.equal(kernel.project({ action: 'clear', path: dir }, exec).ok, true)

// Duplicate cleanup candidate
kernel.patch({ layer: 'L2', kind: 'fact', content: 'duplicate fact', reason: 'test', evidence: [{ quote: 'x' }] })
kernel.patch({ layer: 'L2', kind: 'fact', content: 'duplicate fact', reason: 'test', evidence: [{ quote: 'x' }] })
assert.ok(kernel.cleanup({}).candidates.some(c => c.reason === 'duplicate'))

// Deleting an L3 SOP invalidates the skill catalog immediately.
const sop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'temporary SOP', reason: 'test', evidence: [{ quote: 'temporary' }] })
let invalidations = 0
kernel.setChangeHook(() => { invalidations += 1 })
kernel.deleteRecord(sop.id, exec)
assert.equal(invalidations, 1)
assert.ok(!store.renderIndex().text.includes('temporary-sop'))

// L2/L3 record writes must not change the prompt-facing L1 section; the
// version/count metadata is only for memex_index/status.
const promptIndexBefore = store.renderIndex({ includeMeta: false }).text
kernel.patch({ layer: 'L2', kind: 'fact', content: 'prompt stability fact', reason: 'test', evidence: [{ quote: 'x' }] })
assert.equal(store.renderIndex({ includeMeta: false }).text, promptIndexBefore)
assert.ok(store.renderIndex().text.includes('索引=v'))

// No tool evidence => no candidates
const noTool = { id: 'sess-no-tool', header: { cwd: dir }, snapshotEvents: () => [{ type: 'assistant/message', data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: 'Rule: no tool' }] } } }] }
const empty = kernel.distill({}, { agent: { session: noTool } })
assert.equal(empty.candidates.length, 0)
assert.equal(store.getWorking('sess-no-tool').dirty, false)

const metrics = kernel.metrics().metrics
assert.ok(metrics.patches >= 6)
assert.ok(metrics.distills >= 1)
assert.ok(metrics.commits >= 1)

// Host-approval mode: kernel accepts a profile write without approved=true;
// the tools/pre-execute listener is responsible for the host ask.
const hostConfig = resolveConfig({ dataDir: dir, profileApproval: 'host' })
const hostStore = new MemexStore(hostConfig, logger)
const hostKernel = new MemexKernel(hostStore, hostConfig, ctx, logger)
assert.equal(hostKernel.profile({ action: 'append', content: 'host mode profile', reason: 'test' }).ok, true)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex M3+ kernel tests passed')
