import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-process-'))
const worker = path.join(root, 'test', 'process-worker.mjs')
for (const label of ['A', 'B']) {
  const run = spawnSync(process.execPath, [worker, dir, label], { cwd: root, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
}
const store = new MemexStore(resolveConfig({ dataDir: dir }), { info() {}, warn() {}, error() {} })
const records = store.activeRecords('L2')
assert.equal(records.length, 2)
assert.deepEqual(records.map(record => record.content).sort(), ['process A', 'process B'])
fs.rmSync(dir, { recursive: true, force: true })
console.log('memex process tests passed')
