import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const testDir = path.join(root, 'test')
if (!fs.existsSync(testDir)) {
  console.error('memex: test suite is missing; run from the git checkout with test/ present')
  process.exit(1)
}

const tests = [
  'smoke.mjs', 'm3.mjs', 'm4.mjs', 'guards.mjs', 'reminder.mjs', 'web-api.mjs', 'mcp.mjs',
  'markdown.mjs', 'client.mjs', 'prompt.mjs', 'privacy.mjs', 'store.mjs', 'l1.mjs', 'visibility.mjs',
  'concurrency.mjs', 'process.mjs', 'approval.mjs', 'evidence.mjs', 'budget.mjs', 'secrets.mjs',
  'tool-schema.mjs', 'recall.mjs', 'recall-trace.mjs', 'catalog.mjs', 'prestep.mjs', 'provenance.mjs', 'dreaming.mjs',
  'snippet.mjs', 'reliability.mjs', 'local-only.mjs', 'index-integration.mjs',
]
for (const test of tests) {
  const file = path.join(testDir, test)
  if (!fs.existsSync(file)) {
    console.error(`memex: missing test ${test}`)
    process.exit(1)
  }
  const result = spawnSync(process.execPath, [file], { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
console.log(`memex: ${tests.length} isolated test files passed`)
