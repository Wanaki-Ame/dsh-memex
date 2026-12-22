#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'
import { MemexMcpServer, startMcpStdio } from './server.js'
import { createMcpTools } from './tools.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

function usage() {
  return [
    'Memex MCP stdio server',
    '',
    'Usage:',
    '  memex-mcp [--data-dir <dir>]',
    '  node mcp/cli.js [--data-dir <dir>]',
    '',
    'Options:',
    '  --data-dir <dir>   Memex data directory (default: ~/.dsh/memex or MEMEX_DATA_DIR)',
    '  --help             Show this help',
    '  --version          Show the Memex version',
  ].join('\n')
}

function parseArgs(argv) {
  let dataDir
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return { help: true }
    if (arg === '--version' || arg === '-v') return { version: true }
    if (arg === '--data-dir') {
      dataDir = argv[++i]
      if (!dataDir) throw new Error('--data-dir requires a value')
      continue
    }
    if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length)
      if (!dataDir) throw new Error('--data-dir requires a value')
      continue
    }
    throw new Error(`unknown argument: ${arg}`)
  }
  return { dataDir }
}

const logger = {
  info: message => process.stderr.write(`[memex-mcp] ${message}\n`),
  warn: message => process.stderr.write(`[memex-mcp] ${message}\n`),
  error: message => process.stderr.write(`[memex-mcp] ${message}\n`),
}

async function main() {
  let parsed
  try {
    parsed = parseArgs(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}\n`)
    process.exitCode = 2
    return
  }
  if (parsed.help) {
    process.stdout.write(usage() + '\n')
    return
  }
  if (parsed.version) {
    process.stdout.write(`${pkg.version}\n`)
    return
  }

  const dataDir = parsed.dataDir || process.env.MEMEX_DATA_DIR || ''
  const config = resolveConfig({ dataDir, profileApproval: 'arg' })
  const store = new MemexStore(config, logger)
  const ctx = {
    tools: {},
    get: () => undefined,
  }
  const kernel = new MemexKernel(store, config, ctx, logger)
  const tools = createMcpTools(kernel)
  const server = new MemexMcpServer({
    tools,
    serverInfo: {
      name: 'memex-mcp',
      version: pkg.version,
      title: 'Memex MCP',
      description: 'Memex 本地长期记忆与自进化服务的 MCP 适配。',
    },
    instructions: [
      'Memex 是本地长期记忆服务。',
      'profile 与 L1 是热记忆，L2/L3 按需读取；写长期记忆前先检查是否已有条目，合并或替换而不是重复追加。',
      'L1 只放规则/索引，并受 +20/5000 字符守卫；L2/L3/project 写入需要 evidence，除非 source 为 "user"。',
      '用户画像变更只在用户明确请求时使用 memex_profile，并按需传 approved=true。',
      '不要保存密钥、token、密码、私钥或一次性状态。',
      'MCP 没有 DSH 会话事件，因此不提供 memex_distill；请用 memex_patch 或 memex_commit 直接写入。',
    ].join('\n'),
    logger,
  })
  startMcpStdio({ server, logger })
  logger.info(`started (version ${pkg.version}, dataDir ${config.dataDir})`)
}

main().catch(error => {
  logger.error(error?.stack || String(error))
  process.exitCode = 1
})
