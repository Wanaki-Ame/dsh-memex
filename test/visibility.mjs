import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { projectIdForPath, skillNameForRecord } from '../lib/util.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-visibility-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const user = { trustedSource: 'user' }
const projectScope = `project:${projectIdForPath(dir)}`
const projectExec = { agent: { session: { id: 'project-session', header: { cwd: dir } } } }

const globalRule = kernel.patch({ layer: 'L1', kind: 'rule', content: 'global rule', reason: 'test', source: 'user' }, undefined, user)
const privateRule = kernel.patch({ layer: 'L1', kind: 'rule', content: 'private rule', reason: 'test', source: 'user', sensitivity: 'private' }, undefined, user)
const projectRule = kernel.patch({ layer: 'L1', kind: 'rule', content: 'project rule', reason: 'test', source: 'user', scope: projectScope }, projectExec, user)
const globalSop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'global sop', reason: 'test', source: 'user' }, undefined, user)
const privateSop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'private sop', reason: 'test', source: 'user', sensitivity: 'private' }, undefined, user)
const projectSop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'project sop', reason: 'test', source: 'user', scope: projectScope }, projectExec, user)

const promptIndex = store.renderIndex({ includeMeta: false }).text
assert.ok(promptIndex.includes('global rule'))
assert.ok(promptIndex.includes(skillNameForRecord(store.getRecord(globalSop.id))))
assert.ok(!promptIndex.includes('private rule'))
assert.ok(!promptIndex.includes('project rule'))
assert.ok(!promptIndex.includes('private sop'))
assert.ok(!promptIndex.includes('project sop'))

const skills = store.visibleSkillRecords()
assert.deepEqual(skills.map(record => record.id), [globalSop.id])

assert.equal(kernel.search({ query: 'private' }).results.length, 0)
assert.equal(kernel.search({ query: 'project' }).results.length, 0)
assert.ok(kernel.search({ query: 'project', scope: projectScope }).results.length >= 1)
assert.throws(() => kernel.read({ id: privateRule.id }), /NOT_FOUND/)
assert.throws(() => kernel.read({ id: privateSop.id }), /NOT_FOUND/)
assert.ok(kernel.read({ id: globalRule.id }).content.includes('global rule'))

// Unverified distill candidates are stored but never injected into L1/SOP surfaces.
const unverifiedRule = kernel.patch({ layer: 'L1', kind: 'rule', content: 'u1', reason: 'test', evidence: [{ quote: 'fabricated' }] })
const unverifiedSop = kernel.patch({ layer: 'L3', kind: 'sop', content: 'unverified sop', reason: 'test', evidence: [{ quote: 'fabricated' }] })
assert.equal(store.getRecord(unverifiedRule.id).evidenceStatus, 'unverified')
assert.ok(!store.renderIndex({ includeMeta: false }).text.includes('u1'))
assert.ok(!store.visibleSkillRecords().some(record => record.id === unverifiedSop.id))

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex visibility tests passed')
