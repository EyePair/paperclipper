import { compactDependencies } from './compact-dependencies.mjs'
import { bundleDependencies } from './bundle.mjs'
import { optimize } from './optimize.mjs'
import { scopeProbe } from './port.mjs'
import { thinPostgres } from './thin.mjs'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const target = process.env.PAPERCLIPPER_TARGET || process.platform + '-' + process.arch
export const build = join(root, 'build', target)
export const runtime = join(build, 'runtime')
const read = p => JSON.parse(readFileSync(p, 'utf8'))
const runners = '@paperclipai/server/dist/vendor/paperclip-runner/bin/'
const modular = join(root, 'runtime/node_modules')

export function keep(path, platform) {
  // Runner release includes several foreign daemons and a second Linux copy.
  if (path.startsWith(runners)) {
    const first = path.slice(runners.length).split('/')[0]
    return first === platform || first === 'release-manifest.json'
  }
  if (/(^|\/)@openclaw\/fs-safe-(darwin|linux|win32)-/.test(path)) return false
  if (/(^|\/)(\.bin|__tests__|__fixtures__|\.github|coverage)(\/|$)/.test(path)) return false
  if (/\.(map|tsbuildinfo|d\.[cm]?ts)$/.test(path)) return false
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) return false
  if (!platform.startsWith('win32') && path.endsWith('.exe')) return false
  return true
}

export function bytes(path) {
  const stat = lstatSync(path)
  if (stat.isSymbolicLink()) return 0
  if (!stat.isDirectory()) return stat.size
  return readdirSync(path).reduce((sum, name) => sum + bytes(join(path, name)), 0)
}

function postgresLinks(pg) {
  // npm lifecycle scripts are off. Recreate only relative, internal aliases.
  const table = join(pg, 'native/pg-symlinks.json')
  if (existsSync(table)) {
    for (const {source, target} of read(table)) {
      const file = resolve(pg, source), link = resolve(pg, target)
      if (![file, link].every(p => p.startsWith(join(pg, 'native') + sep))) throw Error('Invalid Postgres link')
      if (!existsSync(link)) symlinkSync(relative(dirname(link), file), link)
    }
  }
  const lib = join(pg, 'native/lib')
  if (target.startsWith('darwin')) {
    for (const file of readdirSync(lib)) {
      const match = /^(lib[^.]+)\.(\d+)(?:\.\d+)+\.dylib$/.exec(file)
      if (!match) continue
      for (const alias of [match[1]+'.dylib',match[1]+'.'+match[2]+'.dylib']) {
        if (!existsSync(join(lib, alias))) symlinkSync(file, join(lib, alias))
      }
    }
  }
}

export async function stage() {
  if (!/^(darwin-arm64|linux-x64|win32-x64)$/.test(target)) throw Error('Unsupported target: '+target)
  // npm ci rejects the SDK version already embedded in the published server.
  // Check npm's actual installation against the committed tarball digests instead.
  const locked = read(join(root, 'runtime/package-lock.json')).packages
  const installed = read(join(modular, '.package-lock.json')).packages
  for (const [name, pkg] of Object.entries(installed)) {
    if (!name || pkg.inBundle) continue
    if (!pkg.integrity || pkg.integrity !== locked[name]?.integrity)
      throw Error('Unexpected runtime dependency: '+name)
  }
  const modules = join(runtime, 'node_modules')
  const native = resolve(root, process.env.PAPERCLIPPER_NATIVE || 'native', 'node_modules')
  const architecture = target.replace('win32-', 'windows-')
  const pg = '@embedded-postgres/' + architecture
  const packages = Object.keys(read(join(root,'native/package.json')).optionalDependencies)
    .filter(name => [target, architecture, target+'-gnu', target+'-msvc'].some(s => name.endsWith(s)))
  for (const name of packages) {
    if (!existsSync(join(native, name, 'package.json'))) throw Error('Missing native dependency: '+name)
  }
  rmSync(runtime, {recursive:true, force:true})
  mkdirSync(runtime, {recursive:true})
  cpSync(modular, modules, {
    recursive: true, verbatimSymlinks: true,
    filter: path => keep(relative(modular, path).split(sep).join('/'), target)
  })
  for (const name of packages) {
    cpSync(join(native, name), join(modules, name), {recursive:true, verbatimSymlinks:true})
  }
  if (target.startsWith('darwin')) thinPostgres(join(modules, pg,'native'), target.split('-')[1])
  postgresLinks(join(modules, pg))
  scopeProbe(join(modules, '@paperclipai/server/dist/index.js'))
  const savedBytes = await optimize(modules,target)
  const beforeBundle = bytes(modules)
  const bundle = await bundleDependencies(runtime)
  savedBytes.bundle = beforeBundle - bytes(modules)
  if (savedBytes.bundle <= 0) throw Error('Dependency bundle did not reduce runtime size')
  Object.assign(savedBytes,await compactDependencies(modules))
  const runner = join(modules, runners, target, 'paperclip-runnerd')
  if (!target.startsWith('win32')) {
    const hash = createHash('sha256').update(readFileSync(runner)).digest('hex')
    const manifest = read(join(modules, runners, 'release-manifest.json'))
    if ('sha256:'+hash !== manifest.platforms[target].sha256) throw Error('Runner integrity check failed')
  }
  for (const f of ['@paperclipai/server/dist/index.js','@paperclipai/server/ui-dist/index.html',
    '@paperclipai/db/dist/migrations/meta/_journal.json',pg+'/native/bin/postgres'+(target.startsWith('win32')?'.exe':'')]) {
    if (!existsSync(join(modules, f))) throw Error('Incomplete stage: '+f)
  }
  cpSync(join(root,'app/server.mjs'), join(runtime,'server.mjs'))
  const report = {target, savedBytes, bundle, server:read(join(modules, '@paperclipai/server/package.json')).version,
    runtimeBytes:bytes(runtime), postgresBytes:bytes(join(modules, pg)),
    runnerBytes:existsSync(runner)?bytes(runner):0, uiBytes:bytes(join(modules,'@paperclipai/server/ui-dist'))}
  writeFileSync(join(build,'sizes.json'),JSON.stringify(report,null,2)+'\n')
  console.log(report)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) stage()
