import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const check = (condition, message) => {
  if (!condition) failures.push(message)
}

function nodeAtLeast(target) {
  const current = process.versions.node.split('.').map(Number)
  const wanted = target.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((current[i] ?? 0) > (wanted[i] ?? 0)) return true
    if ((current[i] ?? 0) < (wanted[i] ?? 0)) return false
  }
  return true
}

const pkgPath = path.join(root, 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
check(nodeAtLeast('22.19.0'), `Node ${process.versions.node} is below 22.19.0`)
check(pkg.name === 'dsh-memex', `unexpected package name: ${pkg.name}`)
check(pkg.type === 'module', 'package.json type must be module')
const dshRange = '>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1'
check(pkg.engines?.dsh === dshRange, `engines.dsh must be ${dshRange}`)
for (const dep of ['@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-tools']) {
  check(pkg.peerDependencies?.[dep] === dshRange, `${dep} peer range must be ${dshRange}`)
}
check(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'missing dsh.bundle.patch')
check(pkg.exports?.['.'] === './index.js', 'missing . export')
check(pkg.files?.includes('index.js') && pkg.files?.includes('lib'), 'files must include runtime files')

const required = [
  'index.js', 'client.js', 'lib/compaction.js', 'lib/config.js', 'lib/evidence.js', 'lib/kernel.js', 'lib/project-context.js', 'lib/prompt.js', 'lib/reminder.js', 'lib/scope.js', 'lib/snippet.js', 'lib/store.js', 'lib/tools.js', 'lib/util.js', 'lib/web-api.js',
  'mcp/cli.js', 'mcp/server.js', 'mcp/tools.js',
  'cordis.patch.yml', 'skills/memex-memory.md', 'locale/en.json', 'locale/zh.json', 'icon.svg',
  'README.md', 'README.en.md', 'INSTALL.md', 'LICENSE', 'CHANGELOG.md', 'scripts/check-local-only.mjs', 'scripts/package.mjs', 'scripts/verify-runtime.mjs',
  'docs/CONTEXT_RELIABILITY.md', 'docs/CONTEXT_RELIABILITY.en.md',
  'docs/RECALL_AND_DREAMING.md', 'docs/RECALL_AND_DREAMING.en.md',
  'docs/VERIFICATION.md', 'docs/VERIFICATION.en.md',
]
for (const file of required) check(fs.existsSync(path.join(root, file)), `missing ${file}`)

const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8')
check(/id:\s*memex\b/.test(patch), 'cordis.patch.yml must insert id: memex')
check(patch.includes(pkg.name), `cordis.patch.yml must reference ${pkg.name}`)

const runtimeFiles = ['index.js', ...fs.readdirSync(path.join(root, 'lib')).filter(f => f.endsWith('.js')).map(f => `lib/${f}`)]
const imports = new Set()
for (const file of runtimeFiles) {
  const text = fs.readFileSync(path.join(root, file), 'utf8')
  for (const match of text.matchAll(/from\s+['"](@deepseek-ai\/[^'"]+)['"]/g)) imports.add(match[1])
  check(!/mnemon/i.test(text), `${file} references Mnemon; Memex must be self-contained`)
}
for (const dep of imports) check(Boolean(pkg.peerDependencies?.[dep]), `import ${dep} is not declared as a peer dependency`)

const mcpFiles = fs.readdirSync(path.join(root, 'mcp')).filter(f => f.endsWith('.js')).map(f => `mcp/${f}`)
for (const file of mcpFiles) {
  const text = fs.readFileSync(path.join(root, file), 'utf8')
  check(!/from\s+['"]@deepseek-ai\//.test(text), `${file} must not import DSH packages; MCP is dependency-free`)
}

for (const file of ['client.js', 'lib/web-api.js']) {
  const text = fs.readFileSync(path.join(root, file), 'utf8')
  check(!/cost-meter|费用明细/.test(text), `${file} must not depend on the optional cost-meter plugin`)
}

const locales = ['en', 'zh']
for (const locale of locales) {
  const file = path.join(root, 'locale', `${locale}.json`)
  if (!fs.existsSync(file)) continue
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  check(typeof data.meta?.title === 'string' && data.meta.title.length > 0, `${locale} locale missing meta.title`)
  check(typeof data.meta?.description === 'string' && data.meta.description.length > 0, `${locale} locale missing meta.description`)
}

if (failures.length > 0) {
  console.error('Memex runtime verification failed:')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log(`Memex runtime OK: ${pkg.name}@${pkg.version}, Node ${process.versions.node}, DSH ${pkg.engines.dsh}`)
console.log(`Peer dependencies provided by host: ${[...imports].join(', ') || '(none)'}`)
