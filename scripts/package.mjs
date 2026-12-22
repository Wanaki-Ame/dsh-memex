import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const release = process.env.MEMEX_RELEASE_DIR
  ? path.resolve(process.env.MEMEX_RELEASE_DIR)
  : path.join(root, 'release')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const folder = path.join(release, `memex-${pkg.version}`)
const tarball = path.join(release, `memex-${pkg.version}.tgz`)
const packed = path.join(release, `${pkg.name.replace(/^@/, '').replace('/', '-')}-${pkg.version}.tgz`)

fs.mkdirSync(release, { recursive: true })
fs.rmSync(folder, { recursive: true, force: true })
fs.mkdirSync(folder, { recursive: true })

function copyEntry(entry) {
  const source = path.join(root, entry)
  const target = path.join(folder, entry)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.cpSync(source, target, { recursive: true })
}

for (const entry of pkg.files) copyEntry(entry)
copyEntry('package.json')
fs.writeFileSync(path.join(release, 'INSTALL.md'), fs.readFileSync(path.join(root, 'INSTALL.md')))
fs.rmSync(tarball, { force: true })
fs.rmSync(packed, { force: true })

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
execFileSync(npm, ['pack', '--pack-destination', release], {
  cwd: root,
  stdio: 'inherit',
  // Node on Windows cannot spawn .cmd files directly; use the shell only for
  // this local packaging helper (arguments are fixed, not user input).
  shell: process.platform === 'win32',
})
if (fs.existsSync(packed)) fs.renameSync(packed, tarball)
const hash = crypto.createHash('sha256').update(fs.readFileSync(tarball)).digest('hex')
fs.writeFileSync(path.join(release, 'SHA256SUMS.txt'), `${hash}  memex-${pkg.version}.tgz\n`)
fs.writeFileSync(path.join(release, 'MANIFEST.json'), JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  generatedAt: new Date().toISOString(),
  dsh: pkg.engines?.dsh,
  node: pkg.engines?.node,
  directory: `memex-${pkg.version}`,
  tarball: `memex-${pkg.version}.tgz`,
  sha256: hash,
}, null, 2) + '\n')

console.log(`Memex release ready: ${folder}`)
console.log(`Tarball: ${tarball}`)
console.log(`SHA256: ${hash}`)
