import assert from 'node:assert/strict'
import {
  STOPWORDS,
  autoRecall,
  buildRecallContext,
  extractTerms,
  formatRecallBlock,
  scoreRecord,
  selectRecall,
} from '../lib/recall.js'
import { MEMEX_DATA_NOTICE } from '../lib/util.js'

const terms = extractTerms('访问外网时 GitHub 下载超时，127.0.0.1:55567')
assert.ok(terms.includes('github'))
assert.ok(terms.includes('127.0.0.1'))
assert.ok(terms.includes('55567'))
assert.ok(terms.includes('外网'))
assert.ok(terms.includes('下载'))
assert.ok(terms.length <= 16)
assert.ok(!extractTerms('这个文件的问题怎么处理').some(term => STOPWORDS.has(term)))
assert.ok(!extractTerms('这个文件的问题怎么处理').includes('文件'))
assert.equal(extractTerms('the and for').length, 0)
assert.equal(extractTerms('', { maxTerms: 3 }).length, 0)
assert.ok(extractTerms('alpha beta gamma delta', { maxTerms: 2 }).length <= 2)

const term = '外网'
assert.equal(scoreRecord({ triggers: ['外网'], title: '', tags: [], content: '' }, [term]).score, 6)
assert.equal(scoreRecord({ triggers: [], title: '外网', tags: [], content: '' }, [term]).score, 5)
assert.equal(scoreRecord({ triggers: [], title: '', tags: ['外网'], content: '' }, [term]).score, 3)
assert.equal(scoreRecord({ triggers: [], title: '', tags: [], content: '外网 外网 外网' }, [term]).score, 2)
assert.equal(scoreRecord({ triggers: ['外网'], title: '外网', tags: ['外网'], content: '外网' }, [term]).score, 15)
assert.equal(scoreRecord({ triggers: ['代理'], title: '', tags: [], content: '' }, ['代理端口']).score, 6)
assert.equal(scoreRecord({ triggers: [], title: 'google', tags: [], content: 'google' }, ['go']).score, 0)
assert.equal(scoreRecord({ triggers: [], title: 'unique-c-record', tags: [], content: '' }, ['unique-c-record']).score, 5)

const base = {
  layer: 'L2', kind: 'fact', status: 'active', sensitivity: 'normal', evidenceStatus: 'verified',
  scope: 'global', triggers: [], title: '', tags: [], content: '',
}
const records = [
  { ...base, id: 'a', title: '外网标题', updatedAt: 10 },
  { ...base, id: 'b', title: '弱匹配', content: '外网', updatedAt: 99 },
  { ...base, id: 'c', title: '外网', triggers: ['外网'], updatedAt: 1 },
  { ...base, id: 'd', title: '外网', evidenceStatus: 'unverified' },
  { ...base, id: 'e', title: '外网', sensitivity: 'private' },
  { ...base, id: 'f', title: '外网', status: 'archived' },
  { ...base, id: 'g', title: '外网', scope: 'project:other' },
  { ...base, id: 'h', title: '外网', scope: 'project:current' },
  { ...base, id: 'i', title: '外网', layer: 'L1' },
]
const selected = selectRecall(records, '', { terms: ['外网'], projectId: 'current', limit: 10 })
assert.deepEqual(selected.map(r => r.id), ['c', 'a', 'h'])
assert.equal(selectRecall(records, '', { terms: ['外网'], limit: 10 }).some(r => r.id === 'h'), false)
assert.equal(selectRecall(records, '', { terms: ['外网'], excludeIds: new Set(['c']), limit: 10 })[0].id, 'a')
assert.equal(selectRecall(records, '', { terms: ['外网'], limit: 1 })[0].id, 'c')
assert.deepEqual(selectRecall(records, '', { terms: ['没有命中'] }), [])
assert.equal(selectRecall(records, '访问外网', { limit: 10 }).some(r => r.id === 'c'), true)

const block = formatRecallBlock([
  { id: 'c', title: '外网代理', content: '外网走 127.0.0.1:55567 token=abcdef123456 sk-abcdefghijklmnopqrstuvwxyz0123456789' },
], { maxChars: 600, snippetChars: 80 })
assert.ok(block.text.includes(MEMEX_DATA_NOTICE))
assert.ok(block.text.includes('外网代理'))
assert.ok(block.text.includes('（c）'))
assert.ok(block.text.length <= 600)
assert.ok(!block.text.includes('sk-abcdefghijklmnopqrstuvwxyz0123456789'))
assert.deepEqual(block.ids, ['c'])
assert.deepEqual(formatRecallBlock([]), { text: '', ids: [], truncated: false })
const tight = formatRecallBlock([
  { id: 'a', title: 'A', content: 'x'.repeat(300) },
  { id: 'b', title: 'B', content: 'y'.repeat(300) },
], { maxChars: 260, snippetChars: 120 })
assert.ok(tight.text.length <= 260)
assert.equal(tight.truncated, true)
assert.ok(tight.text.includes('A'))

const events = [
  { type: 'user/message', data: { message: { role: 'user', content: [{ type: 'text', text: '查看外网下载' }] } } },
  { type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: '需要访问 GitHub' }], source: { kind: 'model' } } } },
  { type: 'tool/call', data: { name: 'memex_search', arguments: { query: 'proxy' } } },
  { type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'result 55567' }] } } },
  { type: 'assistant/message', data: { message: { role: 'assistant', content: [{ type: 'text', text: 'MEMEX INJECTION' }], source: { kind: 'memex' } } } },
]
const context = buildRecallContext({
  messages: [
    { role: 'user', content: [{ type: 'text', text: '用户最新问题' }] },
    { role: 'user', content: [{ type: 'text', text: 'MEMEX INJECTION' }], source: { kind: 'memex' } },
  ],
  session: { snapshotEvents: () => events },
  working: { keyInfo: 'working_key_context' },
  maxChars: 2000,
})
assert.ok(context.includes('用户最新问题'))
assert.ok(context.includes('GitHub'))
assert.ok(context.includes('memex_search'))
assert.ok(context.includes('55567'))
assert.ok(context.includes('working_key_context'))
assert.ok(!context.includes('MEMEX INJECTION'))
assert.ok(buildRecallContext({ messages: [], session: { snapshotEvents: () => [] }, working: {} }).length === 0)

const metrics = []
const autoRecords = [...records, { ...base, id: 'j', title: '外网', updatedAt: 5 }]
const fakeStore = {
  activeRecords: () => autoRecords,
  bumpMetric: name => metrics.push(name),
}
const decision = { messages: [{ role: 'user', content: [{ type: 'text', text: '请访问外网' }] }] }
const working = { reminder: { currentTurn: 1 } }
const first = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }, session: { snapshotEvents: () => [] }, working, decision, projectId: 'current' })
assert.ok(first.notice && first.notice.text.includes('外网'))
assert.equal(first.notice.ids.includes('c'), true)
assert.equal(metrics.length, 1)
const second = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }, session: { snapshotEvents: () => [] }, working, decision, projectId: 'current', state: first.state })
assert.ok(second.notice)
assert.ok(!second.notice.ids.some(id => first.notice.ids.includes(id)))
const third = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }, session: { snapshotEvents: () => [] }, working, decision, projectId: 'current', state: second.state })
assert.equal(third.notice, null)
const nextTurn = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }, session: { snapshotEvents: () => [] }, working: { reminder: { currentTurn: 2 } }, decision, projectId: 'current', state: second.state })
assert.ok(nextTurn.notice)
assert.equal(autoRecall({ store: fakeStore, config: { recallEnabled: false }, session: {}, working, decision }).notice, null)
assert.equal(autoRecall({ store: fakeStore, config: { recallEnabled: true }, session: {}, working, decision, skip: true }).notice, null)
const noHit = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallContextChars: 2000 }, session: { snapshotEvents: () => [] }, working, decision: { messages: [{ role: 'user', content: [{ type: 'text', text: 'the and for' }] }] } })
assert.equal(noHit.notice, null)

console.log('memex recall tests passed')
