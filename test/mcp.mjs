import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memex-mcp-'))
const child = spawn(process.execPath, [path.join(root, 'mcp', 'cli.js'), '--data-dir', dir], {
  cwd: root,
  stdio: ['pipe', 'pipe', 'pipe'],
})

let buffer = ''
let nextId = 1
const pending = new Map()
const stderr = []
child.stderr.on('data', chunk => stderr.push(String(chunk)))

child.stdout.on('data', chunk => {
  buffer += String(chunk)
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (!line) continue
    const message = JSON.parse(line)
    if (message.id !== undefined && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(`${message.error.code}: ${message.error.message}`))
      else resolve(message.result)
    }
  }
})

function request(method, params) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
}

async function callTool(name, args = {}) {
  const result = await request('tools/call', { name, arguments: args })
  assert.equal(result.isError, undefined, `${name} returned isError: ${result.content?.[0]?.text}`)
  return JSON.parse(result.content[0].text)
}

function finish(code) {
  child.stdin.end()
  child.kill()
  fs.rmSync(dir, { recursive: true, force: true })
  if (code !== 0) {
    console.error(stderr.join(''))
    process.exitCode = code
  }
}

try {
  const init = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'memex-mcp-test', version: '0.0.1' },
  })
  assert.equal(init.protocolVersion, '2025-06-18')
  assert.equal(init.serverInfo.name, 'memex-mcp')
  assert.equal(init.capabilities.tools.listChanged, false)
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')

  const list = await request('tools/list', {})
  const names = list.tools.map(tool => tool.name)
  assert.ok(names.includes('memex_status'))
  assert.ok(names.includes('memex_search'))
  assert.ok(names.includes('memex_patch'))
  assert.ok(names.includes('memex_import'))
  assert.ok(names.includes('memex_dream'))
  assert.ok(!names.includes('memex_distill'))
  assert.ok(!names.includes('memex_commit'))
  assert.equal(names.length, 13)

  const status = await callTool('memex_status')
  assert.equal(status.ok, true)
  assert.equal(status.storageMode, 'json-file')

  const patch = await callTool('memex_patch', {
    layer: 'L2',
    kind: 'fact',
    title: 'MCP fact',
    content: 'MCP fact 7788',
    reason: 'MCP test',
    evidence: [{ quote: 'MCP 7788' }],
  })
  assert.equal(patch.ok, true)

  const search = await callTool('memex_search', { query: '7788' })
  assert.ok(search.results.some(result => result.id === patch.id))
  assert.ok(search.results.some(result => result.id === patch.id && Array.isArray(result.matched)))
  assert.ok(search.results.some(result => result.id === patch.id && typeof result.source === 'string'))
  const read = await callTool('memex_read', { id: patch.id })
  assert.match(read.content, /7788/)
  assert.equal(typeof read.source, 'string')
  assert.equal(read.evidenceStatus, 'unverified')
  assert.ok(Array.isArray(read.evidence))
  const dream = await callTool('memex_dream', {})
  assert.equal(dream.dryRun, true)
  assert.ok(Array.isArray(dream.suggestions))

  const profileRead = await callTool('memex_profile', { action: 'get' })
  assert.equal(profileRead.ok, true)
  const profileWrite = await request('tools/call', {
    name: 'memex_profile',
    arguments: { action: 'append', content: 'MCP profile', reason: 'MCP test', approved: true },
  })
  assert.equal(profileWrite.isError, true)
  assert.match(profileWrite.content[0].text, /MCP_PROFILE_WRITE_DISABLED/)
  await assert.rejects(
    () => request('tools/call', { name: 'memex_patch', arguments: { layer: 'L2' } }),
    /-32602|Invalid arguments/,
  )

  const imported = await callTool('memex_import', {
    path: path.join(root, 'test', 'fixtures', 'ga-memory'),
    dry_run: true,
  })
  assert.ok(imported.candidates.length > 0)
  assert.equal(imported.results.length, 0)

  const cleanup = await callTool('memex_cleanup')
  assert.equal(cleanup.ok, true)
  const metrics = await callTool('memex_metrics')
  assert.ok(metrics.metrics.patches >= 1)
  assert.ok(metrics.metrics.searches >= 1)
  assert.equal(metrics.metrics.profiles, 0)
  assert.equal(typeof metrics.metrics.recalls, 'number')

  const ping = await request('ping', {})
  assert.deepEqual(ping, {})

  console.log('memex MCP tests passed')
  finish(0)
} catch (error) {
  console.error(error?.stack || String(error))
  finish(1)
}
