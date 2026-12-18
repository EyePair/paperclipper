import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { root, runtime, build, target, bytes } from './stage.mjs'

// Opt-in, at build time only. Reuse the server lock's host-specific tarballs,
// with their integrity digests, rather than installing every optional CLI.
const selected = [...new Set(process.argv.slice(2))]
const names = {codex:'@openai/codex-', claude:'@anthropic-ai/claude-agent-sdk-'}
if (!selected.length || selected.some(k=>!Object.hasOwn(names,k))) throw Error('Choose codex and/or claude')
if (!process.env.npm_execpath) throw Error('Run via npm run providers -- codex claude')
const source = JSON.parse(readFileSync(join(root,'runtime/package-lock.json'))).packages
const reportFile = join(build,'sizes.json')
const report = JSON.parse(readFileSync(reportFile))
const work = join(build,'providers')
const manifest = {name:'paperclipper-providers', version:'0.1.0', private:true, dependencies:{}}
const packages = {'':manifest}
for (const provider of selected) {
  const name = names[provider]+target
  const path = 'node_modules/'+name
  const pkg = source[path]
  if (!pkg?.integrity || !pkg.resolved.startsWith('https://registry.npmjs.org/') || pkg.dependencies)
    throw Error('Unsupported provider package: '+name)
  manifest.dependencies[name] = pkg.name ? 'npm:'+pkg.name+'@'+pkg.version : pkg.version
  packages[path] = {...pkg, optional:false}
}
mkdirSync(work, {recursive:true})
writeFileSync(join(work,'package.json'),JSON.stringify(manifest))
writeFileSync(join(work,'package-lock.json'),JSON.stringify({name:manifest.name,version:manifest.version,lockfileVersion:3,packages}))
execFileSync(process.execPath,[process.env.npm_execpath,'ci','--ignore-scripts','--no-audit','--no-fund'],{cwd:work,stdio:'inherit'})
for (const name of Object.keys(manifest.dependencies)) {
  cpSync(join(work,'node_modules',name), join(runtime,'node_modules',name),{recursive:true})
}
report.providers = [...new Set([...(report.providers || []),...selected])]
report.runtimeBytes = bytes(runtime)
writeFileSync(reportFile, JSON.stringify(report,null,2)+'\n')
console.log(report)
