import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-m4-'))
const dataDir = path.join(dir, 'data')
const gaDir = path.join(dir, 'ga')
fs.mkdirSync(gaDir, { recursive: true })
fs.writeFileSync(path.join(gaDir, 'global_mem_insight.txt'), '- short rule\n- ' + 'long rule '.repeat(8) + '\n- sk-abcdefghijklmnopqrstuvwx\n')
fs.writeFileSync(path.join(gaDir, 'global_mem.txt'), '## [ENV]\nproxy is 55567\n')
fs.writeFileSync(path.join(gaDir, 'deploy_sop.md'), 'step one\nstep two\n')
fs.writeFileSync(path.join(gaDir, 'ignored.py'), 'print(1)\n')

const config = resolveConfig({ dataDir, requireEvidence: true, allowExternalExport: true })
const store = new MemexStore(config, { warn() {}, info() {} })
const kernel = new MemexKernel(store, config, { tools: { get: () => true }, get: () => undefined }, { warn() {}, info() {} })
const session = { id: 's', header: { cwd: dir }, snapshotEvents: () => [] }
const exec = { agent: { session } }

const preview = kernel.importGa({ path: gaDir, dry_run: true }, exec)
assert.equal(preview.ok, true)
assert.equal(preview.dryRun, true)
assert.equal(preview.candidates.length, 4)
assert.equal(preview.secrets.length, 1)
assert.ok(preview.candidates.some(c => c.layer === 'L1'))
assert.ok(preview.candidates.some(c => c.layer === 'L2'))
assert.ok(preview.candidates.some(c => c.layer === 'L3'))
assert.equal(store.records().length, 0)

const imported = kernel.importGa({ path: gaDir, dry_run: false }, exec)
assert.equal(imported.ok, true)
assert.equal(imported.results.filter(r => r.ok).length, 4)
assert.ok(store.renderIndex().text.includes('short rule'))

const reimported = kernel.importGa({ path: gaDir, dry_run: false }, exec)
assert.equal(reimported.results.length, 0)
assert.ok(reimported.conflicts.length > 0)
assert.throws(() => kernel.importGa({ path: '' }), /IMPORT_PATH_REQUIRED/)

assert.throws(() => kernel.exportStore({ path: path.join(dataDir, 'store.json') }), /EXPORT_PATH_FORBIDDEN/)
assert.throws(() => kernel.exportStore({ path: path.join(dir, 'export.json') }), /EXPORT_PATH_FORBIDDEN/)
const exported = kernel.exportStore({ path: path.join(dir, 'export.json'), allow_external: true })
assert.equal(exported.ok, true)
assert.ok(fs.existsSync(exported.path))
const payload = JSON.parse(fs.readFileSync(exported.path, 'utf8'))
assert.equal(payload.records.length, 4)
assert.ok(store.recentAudit(10).some(entry => entry.action === 'export'))

const defaultExport = kernel.exportStore({})
assert.equal(defaultExport.ok, true)
assert.ok(defaultExport.path.startsWith(path.join(dataDir, 'exports') + path.sep))

fs.rmSync(dir, { recursive: true, force: true })
console.log('memex M4 import/export tests passed')
