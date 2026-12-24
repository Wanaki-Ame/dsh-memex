import assert from 'node:assert/strict'
import {
  describeProvenance,
  formatMatchWhy,
  formatSourceSegment,
  sourceLabel,
  shortSessionId,
} from '../lib/provenance.js'
import { formatRecallBlock, scoreRecord, selectRecall } from '../lib/recall.js'
import { MEMEX_DATA_NOTICE } from '../lib/util.js'

const base = {
  id: 'l2:fact:demo', layer: 'L2', kind: 'fact', title: '演示记录', content: '正文内容',
  source: 'distill', evidenceStatus: 'verified', evidence: [
    { sessionId: 'session-a1b2c3d4', turn: 3, step: 2, eventIndex: 9, toolCallId: 'call-1', quote: 'token=abcdef123456 引用原文', quoteHash: 'hash-1' },
    { sessionId: 'session-e5f6g7h8', turn: 4, step: 1, quote: 'second' },
    { sessionId: 'session-i9j0k1l2', turn: 5, step: 1, quote: 'third' },
  ],
  triggers: ['触发一', '触发二'], tags: ['标签'], createdAt: 100, updatedAt: 200, editedBy: 'tester', status: 'active',
}

const p = describeProvenance(base)
assert.equal(p.source, 'distill')
assert.equal(p.sourceLabel, '会话提纯')
assert.equal(p.evidenceStatus, 'verified')
assert.equal(p.evidenceCount, 3)
assert.equal(p.evidenceRefs.length, 2)
assert.equal(p.evidenceRefs[0].sessionId, 'session-a1b2c3d4')
assert.equal(p.evidenceRefs[0].turn, 3)
assert.equal(p.evidenceRefs[0].step, 2)
assert.equal(p.evidenceRefs[0].eventIndex, 9)
assert.equal(p.evidenceRefs[0].toolCallId, 'call-1')
assert.equal(p.evidenceRefs[0].quote, undefined)
assert.deepEqual(p.triggers, ['触发一', '触发二'])
assert.equal(sourceLabel('user'), '用户/面板')
assert.equal(sourceLabel('import'), 'GA 导入')
assert.equal(sourceLabel('unknown'), '用户/面板')
assert.equal(shortSessionId('session-a1b2c3d4'), 'a1b2c3d4')

const withQuote = describeProvenance(base, { maxEvidence: 1, quoteChars: 12, includeQuote: true })
assert.equal(withQuote.evidenceRefs[0].quote.length <= 12, true)
assert.ok(!withQuote.evidenceRefs[0].quote.includes('abcdef123456'))
assert.equal(describeProvenance({ ...base, source: 'user', evidence: [], evidenceStatus: 'not_required' }).evidenceCount, 0)
assert.equal(describeProvenance({ ...base, source: 'import', privacy: 'private' }).sourceLabel, 'GA 导入')

const sourceSeg = formatSourceSegment(p, { maxChars: 44 })
assert.ok(sourceSeg.startsWith('会话提纯·证据3'))
assert.ok(sourceSeg.includes('sess a1b2c3d4/t3'))
assert.ok(sourceSeg.length <= 44)
assert.ok(formatSourceSegment(describeProvenance({ ...base, evidence: [] }), { maxChars: 44 }).includes('证据0'))
assert.ok(formatSourceSegment(p, { maxChars: 100, includeQuote: true, quoteChars: 16 }).length <= 100)

const scored = scoreRecord(base, ['触发一', '演示'])
assert.equal(scored.fields.triggers, 1)
assert.equal(scored.fields.title, 1)
assert.deepEqual(scored.byField.triggers, ['触发一'])
assert.deepEqual(scored.byField.title, ['演示'])
const why = formatMatchWhy({ score: 11, byField: scored.byField }, { maxChars: 28 })
assert.ok(why.includes('触发词触发一'))
assert.ok(why.includes('标题演示'))
assert.ok(why.includes('分=11'))
assert.ok(why.length <= 28)
assert.equal(formatMatchWhy(null), '')

const selected = selectRecall([base], '', { terms: ['触发一'], projectId: '' })
assert.equal(selected[0].match.score, 6)
assert.deepEqual(selected[0].match.byField.triggers, ['触发一'])
assert.equal(selected[0].matched[0], '触发一')

// A path term containing ".dsh" matches a DSH trigger; why/byField must report
// the actual trigger value (once), not echo the path back as a trigger term.
const pathRecord = {
  ...base, id: 'l2:fact:path', title: 'DSH 工具输出 schema 测试',
  content: 'DSH 工具输出 schema 中嵌套 object 必须显式声明 additionalProperties', triggers: ['DSH', 'schema'], tags: ['Agent'],
}
const pathScored = scoreRecord(pathRecord, ['c:\\users\\ame\\.dsh\\memex\\store.json', 'dsh', 'schema', 'agent'])
assert.deepEqual(pathScored.byField.triggers, ['DSH', 'schema'])
assert.deepEqual(pathScored.byField.tags, ['Agent'])
assert.ok(pathScored.byField.triggers.every(value => value.length < 20 && !value.includes('\\')))
const pathWhy = formatMatchWhy({ score: pathScored.score, byField: pathScored.byField }, { maxChars: 60 })
assert.ok(pathWhy.includes('触发词DSH+schema'))
assert.ok(!pathWhy.includes('users'))

const longItems = [1, 2, 3].map(index => ({
  ...base,
  id: `l2:fact:item-${index}`,
  title: `记录${index}`,
  content: '摘'.repeat(150),
  match: { score: 12, byField: { triggers: ['触发词'], title: ['标题'] } },
}))
const block = formatRecallBlock(longItems, { maxChars: 800, snippetChars: 100 })
assert.ok(block.text.length <= 800)
assert.equal(block.text.includes(MEMEX_DATA_NOTICE), true)
assert.equal(block.ids.length, 3)
assert.ok(block.text.includes('来源: 会话提纯·证据3'))
for (let index = 1; index <= 3; index++) assert.ok(block.text.includes(`记录${index}`))
assert.ok(!block.text.includes('token=abcdef123456'))
const noSource = formatRecallBlock(longItems, { maxChars: 800, snippetChars: 100, showSource: false, showWhy: false })
assert.ok(!noSource.text.includes('来源:'))
assert.ok(!noSource.text.includes('命中:'))
assert.equal(noSource.ids.length, 3)
const injected = formatRecallBlock([{ ...base, title: '标题|注入\n第二行', match: { score: 6, byField: { triggers: ['x|y\nz'] } } }], { maxChars: 800 })
assert.ok(!injected.text.includes('\n第二行'))
assert.ok(injected.text.includes('x|y z'))

console.log('memex provenance tests passed')
