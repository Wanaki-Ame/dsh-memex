import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { checksum } from '../lib/util.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-evidence-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)

const events = [
  { type: 'assistant/message', data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: 'Rule: before tool' }] } } },
  { type: 'tool/call', data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' } },
  { type: 'tool/result', data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'ok 1' }] } } },
  {
    type: 'assistant/message',
    data: {
      turn: 1,
      step: 2,
      message: {
        role: 'assistant',
        content: [{
          type: 'text',
          text: [
            'Rule: good rule',
            '```',
            'Rule: code rule',
            '```',
            '> Rule: quote rule',
            'Fact: after tool c1',
          ].join('\n'),
        }],
      },
    },
  },
  { type: 'tool/call', data: { turn: 2, step: 1, callId: 'c2', name: 'run', arguments: '{}' } },
  { type: 'tool/result', data: { turn: 2, step: 1, message: { role: 'tool', toolCallId: 'c2', isError: true, content: [{ type: 'text', text: 'failed' }] } } },
  { type: 'tool/call', data: { turn: 2, step: 2, callId: 'c3', name: 'run', arguments: '{}' } },
  { type: 'tool/result', data: { turn: 2, step: 2, message: { role: 'tool', toolCallId: 'c3', content: [{ type: 'text', text: 'ok 2' }] } } },
  { type: 'assistant/message', data: { turn: 2, step: 3, message: { role: 'assistant', content: [{ type: 'text', text: 'Fact: nearest tool c3' }] } } },
]
const session = { id: 'sess-evidence', header: { cwd: dir }, snapshotEvents: () => events }
const exec = { agent: { session } }

const distilled = kernel.distill({}, exec)
assert.equal(distilled.ok, true)
const contents = distilled.candidates.map(candidate => candidate.content)
assert.ok(contents.includes('good rule'))
assert.ok(contents.includes('after tool c1'))
assert.ok(contents.includes('nearest tool c3'))
assert.ok(!contents.includes('before tool'))
assert.ok(!contents.includes('code rule'))
assert.ok(!contents.includes('quote rule'))

const nearest = distilled.candidates.find(candidate => candidate.content === 'nearest tool c3')
assert.ok(Array.isArray(nearest.triggers) && nearest.triggers.length >= 1)
assert.equal(nearest.evidence[0].toolCallId, 'c3')
assert.equal(nearest.evidence[0].eventIndex, 8)
assert.equal(nearest.evidence[0].quoteHash, checksum(nearest.evidence[0].quote))

const metricsBefore = kernel.metrics().metrics.commits
const tampered = structuredClone(nearest)
tampered.evidence[0].quote = 'not in the assistant message'
const failed = kernel.commit({ candidates: [tampered] }, exec)
assert.equal(failed.ok, false)
assert.equal(failed.results[0].ok, false)
assert.match(failed.results[0].error, /EVIDENCE_/)
assert.equal(kernel.metrics().metrics.commits, metricsBefore)

const committed = kernel.commit({ candidates: [nearest] }, exec)
assert.equal(committed.ok, true)
assert.equal(kernel.metrics().metrics.commits, metricsBefore + 1)
assert.equal(store.getRecord(committed.results[0].id).evidenceStatus, 'verified')
assert.ok(store.getRecord(committed.results[0].id).triggers.length >= 1)

const mismatch = structuredClone(nearest)
mismatch.content = 'unrelated candidate content'
const rejectedMismatch = kernel.commit({ candidates: [mismatch] }, exec)
assert.equal(rejectedMismatch.ok, false)
assert.match(rejectedMismatch.results[0].error, /EVIDENCE_CONTENT_MISMATCH/)

const failedBoundary = {
  id: 'sess-failure-boundary',
  header: { cwd: dir },
  snapshotEvents: () => [
    { type: 'tool/call', data: { turn: 1, step: 1, callId: 'ok', name: 'read', arguments: '{}' } },
    { type: 'tool/result', data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'ok', content: [{ type: 'text', text: 'ok' }] } } },
    { type: 'tool/call', data: { turn: 1, step: 2, callId: 'bad', name: 'run', arguments: '{}' } },
    { type: 'tool/result', data: { turn: 1, step: 2, message: { role: 'tool', toolCallId: 'bad', isError: true, content: [{ type: 'text', text: 'failed' }] } } },
    { type: 'assistant/message', data: { turn: 1, step: 3, message: { role: 'assistant', content: [{ type: 'text', text: 'Rule: after failed tool result' }] } } },
  ],
}
const boundary = kernel.distill({}, { agent: { session: failedBoundary } })
assert.equal(boundary.candidates.length, 0)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex evidence tests passed')
