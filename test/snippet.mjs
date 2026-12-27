import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { formatRecallBlock } from '../lib/recall.js'
import { matchedSnippet } from '../lib/snippet.js'
import { checksum, now } from '../lib/util.js'

assert.equal(matchedSnippet('', { query: 'x' }), '')
assert.equal(matchedSnippet('a  b\nc', { query: 'a', maxChars: 50 }), 'a b c')
assert.equal(matchedSnippet('short body', { query: 'missing', maxChars: 50 }), 'short body')
assert.ok(matchedSnippet('abcdef', { query: 'missing', maxChars: 4 }).length <= 4)
assert.ok(matchedSnippet('abcdef', { query: 'missing', maxChars: 1 }).length <= 1)

const keyword = '回滚窗口'
const longDoc = `${'普通正文内容。'.repeat(900)}\n本节说明${keyword}必须等待 72 小时并确认发布记录。\n${'后续内容。'.repeat(900)}`
const zh = matchedSnippet(longDoc, { query: keyword, maxChars: 180 })
assert.ok(zh.includes(keyword))
assert.ok(zh.length <= 180)
assert.ok(!/[\r\n]/.test(zh))
assert.ok(zh.startsWith('…') && zh.endsWith('…'))

// Interior hits keep roughly 2/3 of the non-hit budget before the match and
// 1/3 after it (the comment/docs promise ~2/3 before, not the reverse).
const centered = matchedSnippet(`${'a'.repeat(1000)}HIT${'b'.repeat(1000)}`, { query: 'HIT', maxChars: 240 })
const hitPos = centered.indexOf('HIT')
const beforeHit = hitPos - 1
const afterHit = centered.length - (hitPos + 3) - 1
assert.equal(centered.length, 240)
assert.equal(centered.startsWith('…'), true)
assert.equal(centered.endsWith('…'), true)
assert.ok(beforeHit >= 150 && beforeHit <= 162, `before=${beforeHit}`)
assert.ok(afterHit >= 70 && afterHit <= 85, `after=${afterHit}`)
assert.ok(beforeHit > afterHit * 1.7)

const enDoc = `${'filler text '.repeat(800)}The rollback window must wait 72 hours. ${'more filler '.repeat(800)}`
const en = matchedSnippet(enDoc, { query: 'how to check the rollback window', terms: ['rollback', 'window'], maxChars: 160 })
assert.ok(en.includes('rollback window'))
assert.ok(en.length <= 160)

// A match that only appeared in title/triggers falls back to the body start.
const metaOnly = matchedSnippet(`${'x'.repeat(500)} body`, { query: 'title-only', terms: ['trigger-only'], maxChars: 120 })
assert.equal(metaOnly.includes('title-only'), false)
assert.ok(metaOnly.startsWith('x'))
assert.ok(metaOnly.endsWith('…'))

// Secrets are redacted before windowing; the hit itself may be the secret and
// then only the safe body beginning is shown.
const secret = 'sk-abcdefghijklmnopqrstuvwxyz0123456789'
const leakDoc = `prefix ${secret} ${keyword} suffix ${'z'.repeat(400)}`
const redacted = matchedSnippet(leakDoc, { query: keyword, maxChars: 140 })
assert.ok(redacted.includes(keyword))
assert.ok(!redacted.includes(secret))
assert.ok(!redacted.includes('abcdefghijklmnopqrstuvwxyz'))
const hitSecret = matchedSnippet(leakDoc, { query: secret, maxChars: 140 })
assert.ok(!hitSecret.includes(secret))
assert.ok(redacted.length <= 140 && hitSecret.length <= 140)

// Auto-recall snippets also center on the matched term instead of always taking
// the record opening.
const block = formatRecallBlock([{
  id: 'l2:doc:long', layer: 'L2', kind: 'doc', title: '长文档', scope: 'global', status: 'active',
  sensitivity: 'normal', evidenceStatus: 'verified', source: 'user', content: longDoc,
  match: { terms: [keyword], score: 9 },
}], { maxChars: 600, snippetChars: 100, showSource: false, showWhy: false })
assert.ok(block.text.includes(keyword))
assert.ok(block.text.length <= 600)

// Config clamp and memex_search integration.
assert.equal(resolveConfig({ searchSnippetChars: 50 }).searchSnippetChars, 80)
assert.equal(resolveConfig({ searchSnippetChars: 9999 }).searchSnippetChars, 1000)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-snippet-'))
try {
  const store = new MemexStore(resolveConfig({ dataDir: dir, l2MaxBytes: 102400, searchSnippetChars: 200 }), { info() {}, warn() {}, error() {} })
  const ts = now()
  const content = longDoc
  store.upsertRecord({
    id: 'l2:doc:search-long', layer: 'L2', kind: 'doc', scope: 'global', title: '发布流程长文档',
    content, tags: ['发布'], triggers: ['发布'], evidence: [], evidenceStatus: 'verified', source: 'user',
    status: 'active', version: 1, createdAt: ts, updatedAt: ts, checksum: checksum(content), sensitivity: 'normal',
  })
  const results = store.search(keyword)
  assert.equal(results.length, 1)
  assert.ok(results[0].snippet.includes(keyword))
  assert.ok(results[0].snippet.length <= 200)
  assert.ok(!/[\r\n]/.test(results[0].snippet))
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}

console.log('memex snippet tests passed')
