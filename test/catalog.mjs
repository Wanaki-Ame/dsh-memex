import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { projectIdForPath } from '../lib/util.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-catalog-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const trusted = { trustedSource: 'user' }

const visible = kernel.patch({
  layer: 'L2', kind: 'fact', title: '本机代理', content: '访问外网走本机代理端口 55567；GitHub 下载也用它',
  triggers: ['外网', '代理', 'GitHub', '下载', '抓取'], objective: 'ignored',
  reason: 'test', source: 'user',
}, undefined, trusted)
const visible2 = kernel.patch({
  layer: 'L2', kind: 'fact', title: '目录 {{model}}', content: '含 {{x}} 的正文不应进入目录',
  triggers: ['其他触发'], reason: 'test', source: 'user',
}, undefined, trusted)
kernel.patch({
  layer: 'L2', kind: 'fact', title: '私有记录', content: '访问外网私密信息', triggers: ['外网'],
  sensitivity: 'private', reason: 'test', source: 'user',
}, undefined, trusted)
kernel.patch({
  layer: 'L1', kind: 'rule', content: '短规则说明', reason: 'test', source: 'user',
}, undefined, trusted)
const unverified = kernel.patch({
  layer: 'L2', kind: 'fact', title: '未校验记录', content: '访问外网未校验', triggers: ['外网'],
  reason: 'test', evidence: [{ quote: '外网' }],
})
const archived = kernel.patch({
  layer: 'L2', kind: 'doc', title: '归档记录', content: '访问外网归档', triggers: ['外网'],
  reason: 'test', source: 'user',
}, undefined, trusted)
store.archiveRecord(archived.id)
const projectId = projectIdForPath(dir)
const projectExec = { agent: { session: { id: 'cat-session', header: { cwd: dir } } } }
kernel.patch({
  layer: 'L2', kind: 'fact', title: '项目范围记录', content: '访问外网项目范围', scope: `project:${projectId}`,
  triggers: ['外网'], reason: 'test', source: 'user',
}, projectExec, trusted)

const catalog = store.renderL2Catalog()
assert.equal(catalog.count, 2)
assert.equal(catalog.shown, 2)
assert.equal(catalog.truncated, false)
assert.ok(catalog.text.includes('本机代理'))
assert.ok(catalog.text.includes('目录 {{model}}'))
assert.ok(!catalog.text.includes('私有记录'))
assert.ok(!catalog.text.includes('未校验记录'))
assert.ok(!catalog.text.includes('归档记录'))
assert.ok(!catalog.text.includes('项目范围记录'))
assert.ok(!catalog.text.includes('访问外网走本机代理端口'))
assert.ok(catalog.text.includes(visible.id))
assert.ok(catalog.text.includes(visible2.id))
assert.ok(catalog.text.includes('[外网, 代理, GitHub]'))
assert.ok(catalog.items.every(item => !('content' in item)))
assert.ok(catalog.text.length <= 400)

const limited = store.renderL2Catalog({ maxItems: 1 })
assert.equal(limited.shown, 1)
assert.equal(limited.truncated, true)
assert.ok(limited.text.includes('还有 1 条 L2'))
const tiny = store.renderL2Catalog({ maxChars: 80 })
assert.ok(tiny.text.length <= 80)
const noIds = store.renderL2Catalog({ includeId: false })
assert.ok(!noIds.text.includes('（l2:fact:'))

const l2Index = kernel.index({ layer: 'L2' })
assert.equal(l2Index.ok, true)
assert.equal(l2Index.layer, 'L2')
assert.equal(l2Index.total, 2)
assert.equal(l2Index.shown, 2)
assert.equal(Array.isArray(l2Index.catalog), true)
assert.ok(l2Index.catalog.every(item => !('content' in item)))
assert.ok(l2Index.index.includes('本机代理'))
const l1Index = kernel.index({})
assert.equal(l1Index.layer, 'L1')
assert.equal(l1Index.total, 0)
assert.equal(l1Index.catalog.length, 0)
assert.ok(l1Index.index.includes('短规则说明'))

const search = kernel.search({ query: '外网连不上' })
assert.ok(search.results.some(result => result.id === visible.id))
assert.ok(!search.results.some(result => result.id === archived.id))
const projectSearch = kernel.search({ query: '外网连不上', scope: `project:${projectId}` })
assert.ok(projectSearch.results.some(result => result.snippet.includes('项目范围')))
assert.ok(kernel.search({ query: '代理端口' }).results.some(result => result.id === visible.id))

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex catalog tests passed')
