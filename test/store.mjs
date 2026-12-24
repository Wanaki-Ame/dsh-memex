import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-store-'))
const config = resolveConfig({ dataDir: dir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)

kernel.patch({ layer: 'L2', kind: 'fact', content: 'first record', reason: 'test', evidence: [{ quote: 'first' }] })
kernel.patch({ layer: 'L2', kind: 'fact', content: 'second record', reason: 'test', evidence: [{ quote: 'second' }] })
const files = fs.readdirSync(dir)
assert.ok(files.includes('store.json'))
assert.ok(files.includes('store.json.bak'))
assert.ok(!files.some(name => name.startsWith('store.json.tmp-')))

const backup = JSON.parse(fs.readFileSync(path.join(dir, 'store.json.bak'), 'utf8'))
assert.equal(backup.records.length, 2)
assert.equal(backup.records[0].content, 'first record')

// Corrupt main store: quarantine it and recover the previous valid backup.
fs.writeFileSync(path.join(dir, 'store.json'), '{"records":[', 'utf8')
const recovered = new MemexStore(config, logger)
assert.equal(recovered.data.records.length, 2)
assert.equal(recovered.data.records[0].content, 'first record')
assert.equal(recovered.corruptFiles().length, 1)
assert.ok(!fs.existsSync(path.join(dir, 'store.json')))

// Invalid shape is treated as corrupt, not as an empty ready-to-overwrite store.
fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify({ records: 'not-an-array' }))
const shapeRecovered = new MemexStore(config, logger)
assert.equal(shapeRecovered.data.records.length, 2)
assert.equal(shapeRecovered.corruptFiles().length, 2)

// Loading and migrate must not write the store file.
const oldPath = path.join(dir, 'store.json')
const oldStore = {
  schemaVersion: 1,
  profile: { content: '', version: 0, updatedAt: 0 },
  records: [],
  working: {},
  projects: {},
  audit: [],
  meta: { indexVersion: 1, metrics: {} },
}
fs.writeFileSync(oldPath, JSON.stringify(oldStore), 'utf8')
const before = fs.readFileSync(oldPath, 'utf8')
const loaded = new MemexStore(config, logger)
loaded.migrate()
assert.equal(fs.readFileSync(oldPath, 'utf8'), before)
assert.equal(loaded.data.meta.dirtyHintVersion, 2)

// Valid JSON with malformed records is sanitized rather than crashing reads/status.
fs.writeFileSync(oldPath, JSON.stringify({ records: [null, { id: 'legacy', layer: 'L2', kind: 'fact', content: 'legacy' }], working: { bad: null }, projects: {}, audit: [null] }), 'utf8')
const sanitized = new MemexStore(config, logger)
assert.equal(sanitized.activeRecords('L2').length, 1)
assert.doesNotThrow(() => sanitized.status())

const migration = new MemexStore(config, logger)
migration.data.working = {
  legacy: { keyInfo: '', summary: 'x'.repeat(3000) + ' token=abcdef123456', dirty: false, hintShown: false, reminder: {}, updatedAt: Date.now() },
  ghost: { keyInfo: '', summary: '', dirty: false, hintShown: false, reminder: {}, updatedAt: Date.now() - 20 * 60 * 1000 },
}
migration.data.audit = [{ ts: 1, action: 'old', reason: 'token=abcdef123456' }]
migration.migrate()
assert.ok(migration.data.working.legacy.summary.length <= 2015)
assert.ok(!migration.data.working.legacy.summary.includes('abcdef123456'))
assert.ok(!JSON.stringify(migration.data.audit).includes('abcdef123456'))
migration.persistMigration()
assert.ok(!fs.readFileSync(oldPath, 'utf8').includes('abcdef123456'))
assert.equal(JSON.parse(fs.readFileSync(oldPath, 'utf8')).schemaVersion, 2)
assert.equal(migration.data.working.ghost, undefined)

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex store recovery tests passed')
