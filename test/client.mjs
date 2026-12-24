import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const code = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
assert.ok(!/cost-meter|费用明细/.test(code), 'client.js must not depend on the optional cost-meter plugin')
assert.match(code, /L2: \['fact', 'doc'\]/, 'layer/kind options must stay aligned with kernel validation')
assert.match(code, /toLocaleString\('zh-CN'/, 'timestamps must be formatted for display')
assert.match(code, /filter\(session =>/, 'empty working sessions must not clutter the status panel')
assert.match(code, /function SourcePanel\(/, 'panel must expose the Sources tab')
assert.match(code, /tab === 'sources'/, 'Sources tab must be reachable')
assert.match(code, /async function runDream\(/, 'panel must support Dreaming dry-run/apply')
assert.match(code, /provenance\?\.sourceLabel/, 'memory cards must show provenance badges')
let loaded
const React = {
  createElement() { return {} },
  useState(value) { return [value, () => {}] },
  useEffect() {},
  Fragment: Symbol('Fragment'),
}
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(definition) { loaded = definition },
    },
  },
  console,
}
vm.runInNewContext(code, sandbox, { filename: 'client.js' })
assert.ok(loaded, 'client module did not register')
assert.equal(loaded.id, 'dsh-memex')
const plugin = loaded.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})
assert.equal(JSON.stringify(plugin.inject), JSON.stringify(['slots']))
const registered = []
const ctx = {
  slots: {
    inject(name, callback) {
      callback()
    },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  },
}
plugin.apply(ctx)
assert.equal(registered.length, 2)
assert.ok(registered.some(entry => entry.options.name === 'conversation.session.header.actions' && entry.options.id === 'memex-memory'))
assert.ok(registered.some(entry => entry.options.name === 'shell.overlay' && entry.options.id === 'memex-memory-panel'))
console.log('memex client registration tests passed')
