import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tools = fs.readFileSync(path.join(root, 'lib', 'tools.js'), 'utf8')
const mcpTools = fs.readFileSync(path.join(root, 'mcp', 'tools.js'), 'utf8')

// memex_commit must accept the same verifiable evidence shape that distill emits
// and that the kernel verifies. The DSH tool layer rejects undeclared fields.
const commitStart = tools.indexOf("name: 'memex_commit'")
const commitEnd = tools.indexOf('const project = defineTool', commitStart)
const commitBlock = tools.slice(commitStart, commitEnd)
assert.match(commitBlock, /eventIndex:\s*\{\s*type:\s*'integer'/)
assert.match(commitBlock, /quoteHash:\s*\{\s*type:\s*'string'/)
assert.match(commitBlock, /toolCallId:\s*\{\s*type:\s*'string'/)
assert.match(commitBlock, /triggers:\s*\{\s*type:\s*'array',\s*items:\s*\{\s*type:\s*'string'\s*\}\s*\}/)

// MCP intentionally has no distill/commit because it has no DSH session events.
assert.ok(!mcpTools.includes("name: 'memex_commit'"))
assert.ok(!mcpTools.includes("name: 'memex_distill'"))

// distill no longer advertises unimplemented focus/scope parameters.
const distillStart = tools.indexOf("name: 'memex_distill'")
const distillEnd = tools.indexOf('const commit = defineTool', distillStart)
const distillBlock = tools.slice(distillStart, distillEnd)
assert.ok(!distillBlock.includes('focus:'))
assert.ok(!distillBlock.includes('scope:'))
assert.match(distillBlock, /triggers:\s*\{\s*type:\s*'array',\s*items:\s*\{\s*type:\s*'string'\s*\},\s*required:\s*true/)
assert.match(distillBlock, /可直接作为 memex_commit 的 candidates/)

const indexStart = tools.indexOf("name: 'memex_index'")
const indexEnd = tools.indexOf('const read = defineTool', indexStart)
const indexBlock = tools.slice(indexStart, indexEnd)
assert.match(indexBlock, /layer:\s*\{\s*type:\s*'string',\s*enum:\s*\['L1', 'L2'\]/)
assert.match(indexBlock, /catalog: 'array'/)
assert.match(indexBlock, /total: 'integer'/)
assert.match(indexBlock, /execute: async args => kernel\.index\(args\)/)
assert.match(mcpTools, /name: 'memex_index'[\s\S]*?layer:\s*\{\s*type:\s*'string',\s*enum:\s*\['L1', 'L2'\]/)
assert.match(mcpTools, /name: 'memex_index'[\s\S]*?execute: async args => textResult\(kernel\.index\(args\)\)/)

// memex_metrics must surface the auto-recall counter that autoRecall bumps.
const metricsStart = tools.indexOf("name: 'memex_metrics'")
const metricsEnd = tools.indexOf('const importGa = defineTool', metricsStart)
const metricsBlock = tools.slice(metricsStart, metricsEnd)
assert.match(metricsBlock, /recalls:\s*'integer'/)
assert.match(metricsBlock, /自动召回=\$\{value\.recalls\}/)
assert.match(metricsBlock, /recalls:\s*Number\(m\.recalls\)\s*\|\|\s*0/)

const readStart = tools.indexOf("name: 'memex_read'")
const readEnd = tools.indexOf("name: 'memex_search'", readStart)
const readBlock = tools.slice(readStart, readEnd)
assert.match(readBlock, /source: 'string'/)
assert.match(readBlock, /evidence: 'array'/)
assert.match(readBlock, /provenance:\s*\{\s*type:\s*'object',\s*additionalProperties:\s*true/)
const searchStart = tools.indexOf("name: 'memex_search'")
const searchEnd = tools.indexOf("name: 'memex_patch'", searchStart)
const searchBlock = tools.slice(searchStart, searchEnd)
assert.match(searchBlock, /matched:/)
assert.match(searchBlock, /fields:/)
assert.match(searchBlock, /fields:\s*\{\s*type:\s*'object',\s*additionalProperties:\s*true/)
assert.match(searchBlock, /byField:\s*\{\s*type:\s*'object',\s*additionalProperties:\s*true/)
assert.match(searchBlock, /sourceLabel:/)
assert.match(tools, /name: 'memex_dream'[\s\S]*?dry_run:/)
assert.match(tools, /execute: async \(args, exec\) => kernel\.dream\(args, exec\)/)
assert.match(mcpTools, /name: 'memex_dream'[\s\S]*?kernel\.dream\(args, undefined\)/)

console.log('memex tool schema tests passed')
