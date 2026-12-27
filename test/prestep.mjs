import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8')
const preStart = source.indexOf("ctx.on('agent/pre-step'")
const preEnd = source.indexOf("ctx.on('tools/pre-execute'", preStart)
assert.ok(preStart > 0 && preEnd > preStart)
const pre = source.slice(preStart, preEnd)

// The pre-step listener must collect notices instead of returning early per feature,
// so recall + dirty hint + reminder can coexist on the same step.
assert.match(pre, /const extra = \[\]/)
assert.match(pre, /const recalled = autoRecall\(/)
assert.equal((pre.match(/extra\.push\(/g) ?? []).length >= 3, true)
assert.ok(pre.indexOf('autoRecall(') < pre.indexOf('injectDirtyHint'))
assert.ok(pre.indexOf('injectDirtyHint') < pre.indexOf('buildReminderText('))
assert.ok(pre.includes('child && config.recallSkipChild'))
assert.ok(pre.includes('if (!child) {'))
assert.match(pre, /return \{ \.\.\.decision, messages: \[\.\.\.\(decision\.messages \?\? \[\]\), \.\.\.extra\] \}/)
assert.ok(!pre.includes('const message = createUserMessage({'))

// 0.3.0 wiring: compaction restore, pinned project scope, and one-shot project
// context notices are collected before recall and stay parent-session only.
assert.ok(pre.includes('resolveSessionScope('))
assert.ok(pre.includes('pendingCompactionRestores.delete(sessionId)'))
assert.ok(pre.includes('buildCompactionRestoreNotice('))
assert.ok(pre.includes('buildProjectContextNotice('))
assert.ok(pre.includes('projectContextShown'))
assert.ok(pre.includes('scopeMismatchNotified'))
assert.ok(pre.includes("scope?.match ? (scope.pinned?.projectId || '') : ''"))
assert.ok(pre.includes('childScope.current?.projectId'))
assert.ok(pre.indexOf('pendingCompactionRestores.delete') < pre.indexOf('autoRecall('))
assert.ok(pre.indexOf('buildProjectContextNotice') < pre.indexOf('autoRecall('))
assert.ok(pre.indexOf('scopeMismatchNotified') < pre.indexOf('autoRecall('))
assert.ok(source.includes("if (event.type === 'compaction/end')"))
assert.ok(source.includes('isSuccessfulCompactionEvent(event)'))
assert.ok(source.includes('pendingCompactionRestores.add(sessionId)'))
assert.ok(source.includes("ctx.on('session/disposed'"))
assert.ok(source.includes('pendingCompactionRestores.clear()'))
assert.ok(source.includes('projectContextShown.clear()'))
assert.ok(source.includes('scopeMismatchNotified.clear()'))

// Recall state is reset per user turn and cleaned up on unload.
assert.ok(source.includes("if (event.type === 'turn/start') recallState.delete(sessionId)"))
assert.ok(source.includes('recallState.clear()'))
assert.ok(source.includes('function scheduleDreamingIdle()'))
assert.ok(source.includes('function tryRunDreaming('))
assert.ok(source.includes('dreamIsDue('))
assert.ok(source.includes('dreamingInFlight'))
assert.ok(source.includes('clearDreamingIdleTimer()'))

// Child pre-step must not create an empty working session.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-prestep-'))
const config = resolveConfig({ dataDir: dir })
const store = new MemexStore(config, { info() {}, warn() {}, error() {} })
const peeked = store.peekWorking('child-session')
assert.equal(peeked.keyInfo, '')
assert.equal(store.data.working['child-session'], undefined)
fs.rmSync(dir, { recursive: true, force: true })

console.log('memex pre-step composition tests passed')
