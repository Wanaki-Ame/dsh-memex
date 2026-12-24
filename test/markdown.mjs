import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let code = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
code = code.replace(/\r\n/g, '\n')
code = code.replace(
  '    return {\n      inject: [\'slots\'],',
  '    globalThis.__memexMarkdownTest = { Markdown, markdownBlocks, inlineMarkdown }\n    return {\n      inject: [\'slots\'],',
)
let loaded
const React = {
  createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
  useState(value) { return [value, () => {}] },
  useEffect() {},
  Fragment: Symbol('Fragment'),
}
const sandbox = {
  window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
  console,
}
vm.runInNewContext(code, sandbox, { filename: 'client.js' })
assert.ok(loaded, 'client module did not register')
loaded.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})
const { Markdown } = sandbox.__memexMarkdownTest
const tree = Markdown({ text: '# 标题\n\n- **加粗**\n- `代码`\n\n[安全链接](https://example.com)\n\n<script>alert(1)</script>' })
const types = []
const nodes = []
function walk(node) {
  if (!node || typeof node !== 'object') return
  types.push(node.type)
  nodes.push(node)
  for (const child of node.children ?? []) {
    if (Array.isArray(child)) child.forEach(walk)
    else walk(child)
  }
}
walk(tree)
assert.ok(types.includes('h1'))
assert.ok(types.includes('ul'))
assert.ok(types.includes('strong'))
assert.ok(types.includes('code'))
assert.ok(types.includes('a'))
assert.ok(!types.includes('script'), 'raw HTML must not be emitted as an element')
const anchor = nodes.find(node => node.type === 'a')
assert.equal(anchor.props.href, 'https://example.com')
const unsafe = Markdown({ text: '[x](javascript:alert(1))' })
const unsafeNodes = []
function collect(node) {
  if (!node || typeof node !== 'object') return
  unsafeNodes.push(node)
  for (const child of node.children ?? []) {
    if (Array.isArray(child)) child.forEach(collect)
    else collect(child)
  }
}
collect(unsafe)
assert.ok(!unsafeNodes.some(node => node.type === 'a' && /^javascript:/i.test(node.props?.href ?? '')), 'unsafe links must not become href')
const fenced = Markdown({ text: '```js\nconst x = 1\n```' })
assert.ok(JSON.stringify(fenced).includes('const x = 1'))
console.log('memex Markdown tests passed')
