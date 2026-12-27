import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Browser panel code is allowed to call the same-origin /memex/api endpoint.
// It is the only documented network exception and is not part of this scan.
export const ALLOWED_FILES = ['client.js']

export const NETWORK_PATTERNS = [
  { name: 'fetch', re: /\bfetch\s*\(/ },
  { name: 'WebSocket', re: /\bnew\s+WebSocket\b|\bWebSocket\s*\(/ },
  { name: 'network import', re: /\b(?:from|import)\s*\(?\s*['"](?:node:)?(?:https?|http2|net|tls|dgram|dns|undici|axios|got|node-fetch|superagent|ws)['"]/ },
  { name: 'network require', re: /\brequire\s*\(\s*['"](?:node:)?(?:https?|http2|net|tls|dgram|dns|undici|axios|got|node-fetch|superagent|ws)['"]\s*\)/ },
  { name: 'builtin network module', re: /\bprocess\.getBuiltinModule\s*\(\s*['"](?:node:)?(?:https?|http2|net|tls|dgram|dns)['"]/ },
  { name: 'external URL', re: /https?:\/\// },
]

function runtimeFiles(root) {
  const files = []
  const add = (relative) => {
    const full = path.join(root, relative)
    if (!fs.existsSync(full)) return
    if (!fs.statSync(full).isFile()) return
    if (ALLOWED_FILES.includes(relative.replaceAll('\\', '/'))) return
    files.push(relative)
  }
  add('index.js')
  const walk = (relativeDir) => {
    const fullDir = path.join(root, relativeDir)
    if (!fs.existsSync(fullDir)) return
    const entries = fs.readdirSync(fullDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const relative = path.join(relativeDir, entry.name)
      if (entry.isDirectory()) {
        walk(relative)
        continue
      }
      if (!entry.isFile()) continue
      if (!/\.(?:js|mjs|cjs)$/.test(entry.name)) continue
      // The scanner itself necessarily contains the patterns it searches for.
      if (relative.replaceAll('\\', '/') === 'scripts/check-local-only.mjs') continue
      add(relative)
    }
  }
  for (const dir of ['lib', 'mcp', 'scripts']) walk(dir)
  return files
}

export function scanText(text) {
  const hits = []
  for (const pattern of NETWORK_PATTERNS) {
    const flags = pattern.re.flags.includes('g') ? pattern.re.flags : `${pattern.re.flags}g`
    const re = new RegExp(pattern.re.source, flags)
    let match
    while ((match = re.exec(text)) !== null) {
      const line = text.slice(0, match.index).split('\n').length
      hits.push({ pattern: pattern.name, line })
      if (match[0] === '') re.lastIndex += 1
    }
  }
  return hits
}

export function scanLocalOnly(root) {
  const files = runtimeFiles(root)
  const hits = []
  for (const relative of files) {
    const text = fs.readFileSync(path.join(root, relative), 'utf8')
    for (const hit of scanText(text)) hits.push({ file: relative.replaceAll('\\', '/'), ...hit })
  }
  return { files: files.map(file => file.replaceAll('\\', '/')), hits }
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const result = scanLocalOnly(root)
  if (result.hits.length > 0) {
    console.error('Memex local-only check failed: runtime network references found:')
    for (const hit of result.hits) console.error(`- ${hit.file}:${hit.line}: ${hit.pattern}`)
    process.exit(1)
  }
  console.log(`Memex local-only check passed: ${result.files.length} runtime files scanned, 0 network references`)
}
