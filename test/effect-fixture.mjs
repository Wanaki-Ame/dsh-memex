import path from 'node:path'
import { resolveConfig } from '../lib/config.js'
import { MemexStore } from '../lib/store.js'
import { checksum, now, skillNameForRecord } from '../lib/util.js'

const mode = process.argv[2] ?? 'seed'
const dataDir = process.argv[3] || process.env.MEMEX_EFFECT_DATA_DIR
if (!dataDir) {
  throw new Error('effect-fixture requires an explicit dataDir: node test/effect-fixture.mjs seed <dir>')
}
const config = resolveConfig({ dataDir })
if (path.resolve(config.dataDir) === path.resolve(resolveConfig({}).dataDir)) {
  throw new Error('effect-fixture refuses to use the default production dataDir')
}
const store = new MemexStore(config, { warn() {}, info() {} })

const ids = ['l1:rule:memex-effect-rule', 'l2:fact:memex-effect-fact', 'l3:sop:memex-effect-sop']

if (mode === 'seed') {
  store.setProfile('Effect profile: concise answers', { replace: true })
  const nowTs = now()
  const records = [
    {
      id: ids[0], layer: 'L1', kind: 'rule', scope: 'global', title: 'Memex effect rule',
      content: 'Memex effect rule', tags: ['effect'], triggers: [], evidence: [], source: 'user',
      status: 'active', version: 1, createdAt: nowTs, updatedAt: nowTs, checksum: checksum('Memex effect rule'),
      sensitivity: 'normal',
    },
    {
      id: ids[1], layer: 'L2', kind: 'fact', scope: 'global', title: 'Effect fact',
      content: 'effect fact 7788', tags: ['effect'], triggers: [], evidence: [{ quote: 'seed' }], source: 'user',
      status: 'active', version: 1, createdAt: nowTs, updatedAt: nowTs, checksum: checksum('effect fact 7788'),
      sensitivity: 'normal',
    },
    {
      id: ids[2], layer: 'L3', kind: 'sop', scope: 'global', title: 'Memex Effect SOP',
      content: 'effect step', tags: ['effect'], triggers: ['effect'], evidence: [{ quote: 'seed' }], source: 'user',
      status: 'active', version: 1, createdAt: nowTs, updatedAt: nowTs, checksum: checksum('effect step'),
      sensitivity: 'normal',
    },
  ]
  for (const record of records) store.upsertRecord(record)
  console.log('seeded', config.dataDir)
  console.log('skill', skillNameForRecord(records[2]))
} else if (mode === 'clean') {
  for (const id of ids) store.deleteRecord(id)
  store.setProfile('', { replace: true })
  console.log('cleaned', config.dataDir)
} else {
  throw new Error(`unknown mode ${mode}`)
}
