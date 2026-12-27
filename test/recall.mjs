import assert from 'node:assert/strict'
import {
  STOPWORDS,
  autoRecall,
  buildRecallContext,
  extractTerms,
  extractRecallTerms,
  formatRecallBlock,
  latestUserTexts,
  scoreRecord,
  selectRecall,
  suggestTriggers,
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
// Dates, versions and counts must not crowd useful terms out of the cap.
const dated = extractTerms('2026-12-24 18:11:27 发布 0.2.0，检查 15 个测试和 24 个文件，记得回滚', { maxTerms: 10 })
assert.ok(dated.includes('回滚'))
assert.ok(!dated.some(term => /^\d+$/.test(term)))
assert.ok(extractTerms('访问端口 8080 的服务').includes('8080'))
assert.ok(extractTerms('port: 443').includes('443'))
assert.deepEqual(extractTerms('2026-12-24 18:11:27 15 24'), [])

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

const suggested = suggestTriggers('工具输出 schema 中每个嵌套 object 必须显式声明 additionalProperties 并通过 outputSchema 校验', { max: 4 })
assert.ok(suggested.length >= 1 && suggested.length <= 4)
assert.ok(suggested.includes('additionalproperties'))
assert.ok(suggested.includes('outputschema'))
assert.equal(suggested.some(term => /^[\d_.\-/:]+$/.test(term)), false)
assert.ok(suggestTriggers('部署完成后检查回滚窗口并通知负责人', { max: 3 }).length >= 1)
const cjkTriggerTerms = suggestTriggers('是支持嵌套 schema 定义，并在 tool-schema 测试中加静态断言防止回归', { max: 10 })
assert.ok(cjkTriggerTerms.includes('tool-schema'))
for (const bad of ['并在', '持嵌', '是支', '试中', '中加', '并在']) assert.ok(!cjkTriggerTerms.includes(bad))
const deployTriggers = suggestTriggers('部署回滚时先执行 scripts/rollback.ps1 并通知发布负责人', { max: 6 })
assert.ok(deployTriggers.includes('rollback') && deployTriggers.includes('scripts'))
for (const bad of ['并通', '布负', '先执行', '并通知负责人']) assert.ok(!deployTriggers.includes(bad))
for (const term of deployTriggers) assert.ok(!/^(并|先|在)/.test(term))
const proxyTriggers = suggestTriggers('访问外网走本机代理 127.0.0.1:55567', { max: 4 })
assert.ok(proxyTriggers.includes('访问外网走本机代理'))
assert.equal(proxyTriggers.some(term => /^[\d.]+$/.test(term)), false)
assert.deepEqual(suggestTriggers('', { max: 3 }), [])

const block = formatRecallBlock([
  { id: 'c', title: '外网代理', content: '外网走 127.0.0.1:55567 token=abcdef123456 sk-abcdefghijklmnopqrstuvwxyz0123456789' },
], { maxChars: 600, snippetChars: 80 })
assert.ok(block.text.includes(MEMEX_DATA_NOTICE))
assert.ok(block.text.includes('外网代理'))
assert.ok(block.text.includes('（c｜'))
assert.ok(block.text.includes('来源: 用户/面板·证据0'))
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
const recorded = []
const autoRecords = [...records, { ...base, id: 'j', title: '外网', updatedAt: 5 }]
const fakeStore = {
  activeRecords: () => autoRecords,
  bumpMetric: name => metrics.push(name),
  recordRecall: entry => recorded.push(entry),
}
const decision = { messages: [{ role: 'user', content: [{ type: 'text', text: '请访问外网' }] }] }
const working = { reminder: { currentTurn: 1 } }
const first = autoRecall({ store: fakeStore, config: { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }, session: { snapshotEvents: () => [] }, working, decision, projectId: 'current' })
assert.ok(first.notice && first.notice.text.includes('外网'))
assert.equal(first.notice.ids.includes('c'), true)
assert.equal(metrics.length, 1)
assert.equal(recorded.length, 1)
assert.equal(recorded[0].sessionId, '')
assert.ok(recorded[0].items.every(item => !('content' in item) && !('title' in item)))
assert.ok(!JSON.stringify(recorded[0]).includes('请访问外网'))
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

// Latest user messages must win over a long older context; previously the first 16
// terms of the whole context filled up and the new request was never scored.
const rollback = {
  ...base, id: 'rollback', title: '回滚流程', triggers: ['回滚', 'rollback'],
  content: '回滚部署时先执行 scripts/rollback.ps1', updatedAt: 20,
}
const longEn = {
  type: 'assistant/message',
  data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Please review all repository folders, release scripts, test coverage, audit findings, documentation indexes, configuration values, version numbers, dependencies, remote branches, backup files, log paths, environment variables, and permissions.' }] } },
}
const longZh = {
  type: 'assistant/message',
  data: { message: { role: 'assistant', content: [{ type: 'text', text: '请检查当前仓库的目录结构、发布流程、测试报告、审计记录、文档索引、配置项、脚本说明、版本号、依赖关系、远端分支、备份文件、日志位置、参数设置、环境变量、编码格式、路径大小写和权限设置。' }] } },
}
const rollbackStore = { activeRecords: () => [rollback], bumpMetric() {} }
const latestUser = text => ({ role: 'user', content: [{ type: 'text', text }] })
const rollbackConfig = { recallEnabled: true, recallMaxItems: 3, recallMaxChars: 600, recallSnippetChars: 120, recallMinScore: 3, recallContextChars: 2000, recallMaxPerTurn: 2 }
const enSession = { snapshotEvents: () => [longEn] }
const enDecision = { messages: [latestUser('execute a rollback now')] }
assert.ok(extractRecallTerms({ messages: enDecision.messages, session: enSession, working: {}, contextText: buildRecallContext({ messages: enDecision.messages, session: enSession, working: {} }) }).includes('rollback'))
const enRecall = autoRecall({ store: rollbackStore, config: rollbackConfig, session: enSession, working: { reminder: { currentTurn: 1 } }, decision: enDecision })
assert.ok(enRecall.notice && enRecall.notice.text.includes('回滚流程'))
const zhSession = { snapshotEvents: () => [longZh] }
const zhDecision = { messages: [latestUser('现在需要立即回滚部署')] }
const zhRecall = autoRecall({ store: rollbackStore, config: rollbackConfig, session: zhSession, working: { reminder: { currentTurn: 1 } }, decision: zhDecision })
assert.ok(zhRecall.notice && zhRecall.notice.text.includes('回滚流程'))
// At later steps decision.messages can be empty; the latest user event must still win.
const userEvent = { type: 'user/message', data: { message: latestUser('现在需要立即回滚部署') } }
const eventOnlySession = { snapshotEvents: () => [longZh, userEvent] }
assert.deepEqual(latestUserTexts({ messages: [], session: eventOnlySession }), ['现在需要立即回滚部署'])
const eventRecall = autoRecall({ store: rollbackStore, config: rollbackConfig, session: eventOnlySession, working: { reminder: { currentTurn: 1 } }, decision: { messages: [] } })
assert.ok(eventRecall.notice && eventRecall.notice.text.includes('回滚流程'))
// Memex's own notices never become recall context.
assert.deepEqual(latestUserTexts({
  messages: [{ role: 'user', source: { kind: 'memex' }, content: [{ type: 'text', text: 'MEMEX notice' }] }, latestUser('real question')],
  session: { snapshotEvents: () => [{ type: 'user/message', data: { message: { role: 'user', source: { kind: 'memex' }, content: [{ type: 'text', text: 'injected notice' }] } } }] },
}), ['real question'])

// Real DSH user/message events store the message directly under data (not
// data.message), and DSH appends user-role injected context notices after the
// human prompt (runtime-context, skill-catalog, time-context, memex). Those
// injected notices must never replace the actual user request.
const dshUserEvent = (text, kind = 'user') => ({
  type: 'user/message',
  data: { role: 'user', source: { kind }, content: [{ type: 'text', text }] },
})
const injectedMessages = [
  latestUser('现在需要立即回滚部署'),
  { role: 'user', source: { kind: 'runtime-context', form: 'snapshot' }, content: [{ type: 'text', text: 'Current working directory: wsA' }] },
  { role: 'user', source: { kind: 'skill-catalog', form: 'catalog' }, content: [{ type: 'text', text: 'A skill is available' }] },
  { role: 'user', source: { kind: 'time-context', form: 'snapshot' }, content: [{ type: 'text', text: 'Time sampled while preparing step' }] },
  { role: 'user', source: { kind: 'memex', form: 'notice' }, content: [{ type: 'text', text: 'MEMEX notice' }] },
]
const dshEventSession = {
  snapshotEvents: () => [
    dshUserEvent('上一次的问题'),
    dshUserEvent('现在需要立即回滚部署'),
    dshUserEvent('Current working directory: wsB', 'runtime-context'),
    dshUserEvent('MEMEX notice', 'memex'),
  ],
}
assert.deepEqual(latestUserTexts({ messages: injectedMessages, session: dshEventSession }), ['现在需要立即回滚部署'])
assert.deepEqual(latestUserTexts({ messages: [], session: dshEventSession }), ['现在需要立即回滚部署'])
const injectedContextRecall = autoRecall({
  store: rollbackStore,
  config: rollbackConfig,
  session: { snapshotEvents: () => [] },
  working: { reminder: { currentTurn: 1 } },
  projectId: '',
  decision: { messages: injectedMessages },
})
assert.ok(injectedContextRecall.notice && injectedContextRecall.notice.text.includes('回滚流程'))
const dshShapeRecall = autoRecall({
  store: rollbackStore,
  config: rollbackConfig,
  session: dshEventSession,
  working: { reminder: { currentTurn: 1 } },
  projectId: '',
  decision: { messages: [] },
})
assert.ok(dshShapeRecall.notice && dshShapeRecall.notice.text.includes('回滚流程'))

// On-demand gate: an unrelated current request must not be recalled just
// because older user/assistant context still mentions the memory topic.
const staleMessages = [latestUser('上次我们讨论回滚部署'), latestUser('今天天气怎么样')]
const staleEvents = [
  { type: 'user/message', data: { message: latestUser('上次我们讨论回滚部署') } },
  longZh,
  userEvent,
  { type: 'user/message', data: { message: latestUser('今天天气怎么样') } },
]
const staleSession = { snapshotEvents: () => staleEvents }
assert.deepEqual(latestUserTexts({ messages: staleMessages, session: staleSession }), ['今天天气怎么样'])
assert.deepEqual(latestUserTexts({ messages: staleMessages, session: staleSession, limit: 2 }), ['今天天气怎么样', '上次我们讨论回滚部署'])
const unrelated = autoRecall({
  store: rollbackStore, config: rollbackConfig, session: staleSession,
  working: { reminder: { currentTurn: 3 } },
  decision: { messages: staleMessages },
})
assert.equal(unrelated.notice, null, 'stale previous user/context must not trigger a recall')
const keyInfoRecall = autoRecall({
  store: rollbackStore, config: rollbackConfig, session: staleSession,
  working: { keyInfo: '当前任务需要回滚部署', reminder: { currentTurn: 3 } },
  decision: { messages: [latestUser('请继续')] },
})
assert.ok(keyInfoRecall.notice && keyInfoRecall.notice.text.includes('回滚流程'), 'working.keyInfo may explicitly keep a topic in demand')

// Recall diagnostics: every candidate hit (including below-threshold near
// misses) records the request terms, candidate scores and threshold snapshot,
// without ever persisting raw prompt/context text.
const traceEntries = []
const traceRecalls = []
const traceStore = {
  activeRecords: () => autoRecords,
  bumpMetric() {},
  recordRecall: entry => traceRecalls.push(entry),
  recordRecallTrace: entry => traceEntries.push(entry),
}
const traceConfig = { ...rollbackConfig, recallTraceEnabled: true, recallTraceMaxItems: 3, recallMaxChars: 800 }
const traceDecision = { messages: [latestUser('请访问外网 proxy')] }
const injected = autoRecall({
  store: traceStore, config: traceConfig, session: { id: 'session-trace', snapshotEvents: () => [] },
  working: { keyInfo: '回滚部署', reminder: { currentTurn: 1 } },
  decision: traceDecision, projectId: 'current', child: true,
})
assert.ok(injected.notice && injected.notice.ids.includes('c'))
assert.equal(traceEntries.length, 1)
const injectedTrace = traceEntries[0]
assert.equal(injectedTrace.outcome, 'injected')
assert.equal(injectedTrace.injected, true)
assert.equal(injectedTrace.child, true)
assert.equal(injectedTrace.sessionId, 'session-trace')
assert.equal(injectedTrace.turn, 1)
assert.deepEqual(injectedTrace.threshold, { minScore: 3, maxItems: 3, maxPerTurn: 2, maxChars: 800, contextChars: 2000 })
assert.ok(injectedTrace.terms.user.includes('外网'))
assert.ok(injectedTrace.terms.working.includes('回滚'))
assert.ok(injectedTrace.terms.priority.includes('外网'))
assert.ok(injectedTrace.candidates.some(candidate => (
  candidate.id === 'c' && candidate.selected === true && candidate.priorityScore >= 3
  && candidate.score >= 3 && candidate.priorityByField.triggers.includes('外网')
)))
assert.ok(injectedTrace.candidates.every(candidate => candidate.selected === injected.notice.ids.includes(candidate.id)))
assert.deepEqual(injectedTrace.injectedIds, injected.notice.ids)
assert.ok(!JSON.stringify(injectedTrace).includes('请访问外网'))
assert.equal(traceRecalls.length, 1)
assert.equal(traceRecalls[0].minScore, 3)
assert.ok(traceRecalls[0].priorityTerms.includes('外网'))
assert.ok(!JSON.stringify(traceRecalls[0]).includes('请访问外网'))

// Below-threshold near misses are recorded for later threshold tuning and do
// not inject or count as a recall.
const weakRecord = { ...base, id: 'weak', title: '天气', content: '外网 外网', updatedAt: 1 }
const belowTraces = []
const belowRecalls = []
const belowStore = {
  activeRecords: () => [weakRecord],
  bumpMetric() {},
  recordRecall: entry => belowRecalls.push(entry),
  recordRecallTrace: entry => belowTraces.push(entry),
}
const below = autoRecall({
  store: belowStore, config: traceConfig, session: { id: 'session-below', snapshotEvents: () => [] },
  working: { reminder: { currentTurn: 1 } }, decision: traceDecision,
})
assert.equal(below.notice, null)
assert.equal(belowRecalls.length, 0)
assert.equal(belowTraces.length, 1)
assert.equal(belowTraces[0].outcome, 'below_threshold')
assert.equal(belowTraces[0].injected, false)
assert.equal(belowTraces[0].candidates.length, 1)
assert.equal(belowTraces[0].candidates[0].id, 'weak')
assert.equal(belowTraces[0].candidates[0].priorityScore, 2)
assert.equal(belowTraces[0].candidates[0].selected, false)
assert.ok(belowTraces[0].terms.priority.includes('外网'))

// Zero-overlap prompts and disabled recall are not recall decisions, so they
// do not write trace rows.
const quietTraces = []
const quietStore = { activeRecords: () => [rollback], bumpMetric() {}, recordRecallTrace: entry => quietTraces.push(entry) }
autoRecall({
  store: quietStore, config: rollbackConfig, session: { id: 'session-quiet', snapshotEvents: () => [] },
  working: { reminder: { currentTurn: 1 } }, decision: { messages: [latestUser('今天天气怎么样')] },
})
autoRecall({
  store: quietStore, config: { ...rollbackConfig, recallEnabled: false }, session: { id: 'session-quiet', snapshotEvents: () => [] },
  working: { reminder: { currentTurn: 1 } }, decision: { messages: [latestUser('现在需要立即回滚部署')] },
})
assert.equal(quietTraces.length, 0)

console.log('memex recall tests passed')
