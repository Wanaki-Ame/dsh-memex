import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { MemexKernel } from '../lib/kernel.js'

const dataDir = process.argv[2]
const label = process.argv[3] || 'worker'
if (!dataDir) throw new Error('dataDir required')
const config = resolveConfig({ dataDir })
const logger = { info() {}, warn() {}, error() {} }
const store = new MemexStore(config, logger)
const kernel = new MemexKernel(store, config, { tools: { get: () => undefined }, get: () => undefined }, logger)
const result = kernel.patch({
  layer: 'L2',
  kind: 'fact',
  content: `process ${label}`,
  reason: 'process test',
  evidence: [{ quote: label }],
})
console.log(JSON.stringify({ id: result.id }))
store.flushMetrics()
