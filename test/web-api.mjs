import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { createWebApiHandler } from '../lib/web-api.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-web-'))
const config = resolveConfig({ dataDir: dir, profileApproval: 'arg' })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: {}, get: () => undefined }, logger)
const handler = createWebApiHandler({ store, kernel, config, logger })

function makeReq(method, url, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  return req
}

function makeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    chunks: [],
    setHeader(name, value) { this.headers[name] = value },
    end(chunk) {
      if (chunk !== undefined) this.chunks.push(Buffer.from(chunk))
      this.body = Buffer.concat(this.chunks).toString('utf8')
      this.done = true
    },
  }
  return res
}

async function call(method, url, body) {
  const res = makeRes()
  await handler(makeReq(method, url, body), res)
  return { status: res.statusCode, json: JSON.parse(res.body) }
}

try {
  let state = await call('GET', '/memex/api/state')
  assert.equal(state.status, 200)
  assert.equal(state.json.ok, true)
  assert.equal(state.json.records.length, 0)
  assert.equal(state.json.recordTotal, 0)
  assert.equal(state.json.workingTotal, 0)
  assert.equal(state.json.auditTotal, 0)
  assert.equal(state.json.reminder.settings.enabled, true)
  assert.equal(state.json.reminder.source, 'config')

  const reminder = await call('POST', '/memex/api/reminder', {
    settings: {
      enabled: false,
      onTurnEnd: true,
      oncePerConversation: false,
      everySteps: 7,
      minSteps: 3,
      projects: [{ workspacePath: 'D:\\Workspace\\example-project', enabled: true, everySteps: 5 }],
    },
  })
  assert.equal(reminder.status, 200)
  assert.equal(reminder.json.settings.enabled, false)
  assert.equal(reminder.json.settings.oncePerConversation, false)
  assert.equal(reminder.json.settings.everySteps, 7)
  assert.equal(reminder.json.settings.projects.length, 1)
  assert.equal(reminder.json.source, 'store')
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.reminder.settings.enabled, false)
  assert.equal(state.json.reminder.source, 'store')

  const resetReminder = await call('DELETE', '/memex/api/reminder')
  assert.equal(resetReminder.status, 200)
  assert.equal(resetReminder.json.settings.enabled, true)
  assert.equal(resetReminder.json.source, 'config')

  const created = await call('POST', '/memex/api/records', {
    layer: 'L2',
    kind: 'fact',
    title: 'UI fact',
    content: 'UI fact 9900',
  })
  assert.equal(created.status, 200)
  assert.equal(created.json.ok, true)
  const id = created.json.id
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.records.length, 1)
  assert.equal(state.json.records[0].content, 'UI fact 9900')
  assert.equal(state.json.records[0].source, 'user')
  assert.equal(state.json.records[0].editedBy, 'memex-ui')

  const updated = await call('POST', '/memex/api/records', { id, title: 'UI fact updated', content: 'UI fact 9901' })
  assert.equal(updated.status, 200)
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.records[0].title, 'UI fact updated')
  assert.equal(state.json.records[0].content, 'UI fact 9901')

  const distilled = kernel.patch({
    layer: 'L2', kind: 'fact', content: 'distill fact', reason: 'test',
    evidence: [{ quote: 'distill evidence' }],
  })
  const editedDistilled = await call('POST', '/memex/api/records', { id: distilled.id, title: 'distill fact edited', content: 'distill fact edited' })
  assert.equal(editedDistilled.status, 200)
  state = await call('GET', '/memex/api/state')
  const distillRecord = state.json.records.find(record => record.id === distilled.id)
  assert.equal(distillRecord.source, 'distill')
  assert.equal(distillRecord.evidence[0].quote, 'distill evidence')
  assert.equal(distillRecord.editedBy, 'memex-ui')

  const profile = await call('POST', '/memex/api/profile', { content: 'UI profile' })
  assert.equal(profile.status, 200)
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.profile.content, 'UI profile')

  const cleared = await call('DELETE', '/memex/api/profile')
  assert.equal(cleared.status, 200)
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.profile.content, '')

  const deleted = await call('DELETE', `/memex/api/records/${encodeURIComponent(id)}`)
  assert.equal(deleted.status, 200)
  await call('DELETE', `/memex/api/records/${encodeURIComponent(distilled.id)}`)
  state = await call('GET', '/memex/api/state')
  assert.equal(state.json.records.length, 0)

  const missing = await call('DELETE', '/memex/api/records/no-such-record')
  assert.equal(missing.status, 400)
  assert.equal(missing.json.ok, false)

  console.log('memex web API tests passed')
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
