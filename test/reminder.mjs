import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import {
  buildReminderText,
  normalizeReminderSettings,
  resolveEffectiveReminder,
  resolveProjectIdentity,
  resolveReminderSettings,
  shouldRemindBySteps,
  shouldRemindOnTurnEnd,
} from '../lib/reminder.js'

const defaults = normalizeReminderSettings({})
const exampleWorkspace = path.join('D:', 'Workspace', 'example-project')
assert.equal(defaults.enabled, true)
assert.equal(defaults.onTurnEnd, true)
assert.equal(defaults.remindersPerTurn, 1)
assert.equal(defaults.everySteps, 15)
assert.equal(defaults.minSteps, 10)
assert.deepEqual(defaults.projects, [])
assert.equal(normalizeReminderSettings({ remindersPerTurn: 3 }).remindersPerTurn, 3)
assert.equal(normalizeReminderSettings({ remindersPerTurn: -1 }).remindersPerTurn, 0)
assert.equal(normalizeReminderSettings({ oncePerConversation: true }).remindersPerTurn, 1)
assert.equal(normalizeReminderSettings({ oncePerConversation: false }).remindersPerTurn, 0)

const normalized = normalizeReminderSettings({
  enabled: false,
  everySteps: 5000,
  minSteps: -3,
  projects: [
    { workspacePath: exampleWorkspace, enabled: true, oncePerConversation: false, everySteps: 8 },
    { workspacePath: '', projectId: 'proj-1', onTurnEnd: false },
    { workspacePath: '' },
  ],
})
assert.equal(normalized.enabled, false)
assert.equal(normalized.everySteps, 1000)
assert.equal(normalized.minSteps, 0)
assert.equal(normalized.projects.length, 2)
assert.equal(normalized.projects[0].workspacePath, path.resolve(exampleWorkspace))
assert.equal(normalized.projects[0].everySteps, 8)
assert.equal(normalized.projects[0].remindersPerTurn, 0)
assert.equal(normalized.projects[1].projectId, 'proj-1')
assert.equal(normalized.projects[1].onTurnEnd, false)

const project = resolveProjectIdentity(
  { get: name => (name === 'workingDirectory' ? { get: () => exampleWorkspace } : undefined) },
  { id: 's1', header: {} },
)
assert.equal(project.workspacePath, path.resolve(exampleWorkspace))
assert.ok(project.projectId.startsWith('example-project-'))

const effective = resolveEffectiveReminder(normalized, project)
assert.equal(effective.matched, true)
assert.equal(effective.enabled, true)
assert.equal(effective.everySteps, 8)
assert.equal(effective.minSteps, 0)
assert.equal(effective.remindersPerTurn, 0)

const fallback = resolveEffectiveReminder(normalized, { workspacePath: 'E:\\Codex\\Other', projectId: 'other-1' })
assert.equal(fallback.matched, false)
assert.equal(fallback.enabled, false)

const baseState = {
  turnSteps: 10,
  turnHadToolResult: true,
  turnStartedAt: 100,
  lastMemoryAt: 0,
  lastReminderTurn: 0,
  pendingTurnEnd: false,
  stepsSinceReminder: 0,
  remindersThisTurn: 0,
}
const enabled = { enabled: true, onTurnEnd: true, remindersPerTurn: 1, everySteps: 15, minSteps: 10 }
assert.equal(shouldRemindOnTurnEnd(baseState, enabled, 1), true)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, turnSteps: 9 }, enabled, 1), false)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, turnHadToolResult: false }, enabled, 1), false)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, lastMemoryAt: 150 }, enabled, 1), false)
assert.equal(shouldRemindOnTurnEnd(baseState, { ...enabled, enabled: false }, 1), false)
assert.equal(shouldRemindOnTurnEnd(baseState, { ...enabled, onTurnEnd: false }, 1), false)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, remindersThisTurn: 1 }, enabled, 1), false)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, remindersThisTurn: 1 }, { ...enabled, remindersPerTurn: 2 }, 1), true)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, remindersThisTurn: 5 }, { ...enabled, remindersPerTurn: 0 }, 1), true)
assert.equal(shouldRemindOnTurnEnd({ ...baseState, remindedOnce: true, remindersThisTurn: 0 }, enabled, 1), true)

assert.equal(shouldRemindBySteps({ stepsSinceReminder: 15 }, enabled), true)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 14 }, enabled), false)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 10 }, { ...enabled, everySteps: 5 }), true)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 100 }, { ...enabled, everySteps: 0 }), false)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 15, remindersThisTurn: 1 }, enabled), false)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 15, remindersThisTurn: 1 }, { ...enabled, remindersPerTurn: 2 }), true)
assert.equal(shouldRemindBySteps({ stepsSinceReminder: 15, remindersThisTurn: 5 }, { ...enabled, remindersPerTurn: 0 }), true)

assert.ok(buildReminderText({ reason: 'turn-end', turnSteps: 12 }).includes('任务已完成（本轮 12 个步骤）'))
assert.ok(buildReminderText({ reason: 'steps', steps: 15 }).includes('本任务已进行 15 个步骤'))
assert.ok(buildReminderText({ reason: 'steps', steps: 15 }).includes('memex_distill'))
assert.ok(buildReminderText({ reason: 'steps', steps: 15 }).includes('事实:'))
assert.ok(buildReminderText({ reason: 'steps', steps: 15 }).includes('evidence'))
assert.ok(buildReminderText({ reason: 'steps', steps: 15 }).includes('不会自动写入'))

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-reminder-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)

store.updateReminder('s1', { stepsSinceReminder: 7, turnSteps: 3, turnHadToolResult: true, currentTurn: 2 })
assert.equal(store.getReminder('s1').stepsSinceReminder, 7)
store.markReminderShown('s1', { turn: 2 })
assert.equal(store.getReminder('s1').stepsSinceReminder, 0)
assert.equal(store.getReminder('s1').lastReminderTurn, 2)
assert.equal(store.getReminder('s1').remindedOnce, true)
assert.equal(store.getReminder('s1').remindersThisTurn, 1)
store.updateReminder('s1', { stepsSinceReminder: 4, pendingTurnEnd: true })
store.resetReminder('s1', { memoryActivity: true })
assert.equal(store.getReminder('s1').stepsSinceReminder, 0)
assert.equal(store.getReminder('s1').pendingTurnEnd, false)
assert.equal(store.getReminder('s1').remindedOnce, true)
assert.ok(store.getReminder('s1').lastMemoryAt > 0)

const override = { enabled: false, onTurnEnd: true, everySteps: 9, minSteps: 4, projects: [] }
store.setReminderOverride(override)
assert.equal(resolveReminderSettings(config, store).enabled, false)
assert.equal(resolveReminderSettings(config, store).everySteps, 9)
store.clearReminderOverride()
assert.equal(resolveReminderSettings(config, store).enabled, true)

store.updateReminder('s2', { stepsSinceReminder: 5 })
kernel.patch({ layer: 'L2', kind: 'fact', content: 'reminder reset fact', reason: 'test', source: 'user' }, { agent: { session: { id: 's2' } } }, { trustedSource: 'user' })
assert.equal(store.getReminder('s2').stepsSinceReminder, 0)
assert.ok(store.getReminder('s2').lastMemoryAt > 0)

store.updateReminder('s4', { pendingTurnEnd: true, pendingTurnEndSteps: 12 })
assert.equal(store.getReminder('s4').pendingTurnEndSteps, 12)
store.markReminderShown('s4', { turn: 3, countThisTurn: false })
assert.equal(store.getReminder('s4').pendingTurnEndSteps, 0)
assert.equal(store.getReminder('s4').remindersThisTurn, 0)
store.markReminderShown('s4', { turn: 3 })
assert.equal(store.getReminder('s4').remindersThisTurn, 1)

store.updateReminder('s3', { stepsSinceReminder: 9 })
kernel.distill({}, { agent: { session: { id: 's3', snapshotEvents: () => [] } } })
assert.equal(store.getReminder('s3').stepsSinceReminder, 0)
assert.ok(store.getReminder('s3').lastMemoryAt > 0)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex reminder tests passed')
