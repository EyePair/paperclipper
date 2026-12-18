import { parse } from 'acorn'
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

// Only static imports in the pinned server. Workers, the runner, native modules,
// and packages that locate their assets via import.meta.url stay on disk.
const selected = /^(?:@(?:ai-sdk|openrouter|aws-sdk|chat-adapter|vercel)\/|(?:ai|better-auth|chat|chokidar|dompurify|light-my-request|svix)(?:$|\/))/
const posix = path => path.split(sep).join('/')
const manifest = dir => JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))

// Match Node's nearest installed package, including dependencies nested inside
// the upstream server tarball. Never fall through to the build's node_modules.
function lookup(root, dir, name) {
  if (!/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name)) throw Error('Invalid dependency name: '+name)
  while (true) {
    const pkg = join(dir,'node_modules',name)
    if (existsSync(join(pkg,'package.json'))) return pkg
    if (dir === root || dirname(dir) === dir) return
    dir = dirname(dir)
  }
}

function partition(root, server, bundled) {
  const keep = new Set(), candidates = new Set()
  function visit(dir, group) {
    if (!dir || group.has(dir)) return
    group.add(dir)
    const pkg = manifest(dir)
    for (const name of Object.keys({...pkg.dependencies,...pkg.optionalDependencies,...pkg.peerDependencies})) {
      const dep = lookup(root,dir,name)
      visit(dep, dir === server && bundled.has(name) ? candidates : group)
    }
  }
  visit(server,keep)
  visit(lookup(root,root,'@paperclipai/teams-catalog'),keep)
  for (const dir of keep) candidates.delete(dir)
  return {keep,candidates}
}

function collect(server, outdir) {
  const entries = new Map(), edits = new Map()
  const dist = join(server,'dist')
  for (const name of readdirSync(dist,{recursive:true}).sort()) {
    if (!name.endsWith('.js') || posix(name).startsWith('vendor/')) continue
    const file = join(dist,name)
    const source = readFileSync(file,'utf8')
    const {body} = parse(source,{ecmaVersion:'latest',sourceType:'module'})
    let output = source
    for (const node of body.reverse()) {
      if (!node.source || !selected.test(node.source.value)) continue
      const specifier = node.source.value
      if (node.type !== 'ImportDeclaration' || !node.specifiers.length) throw Error('Review import: '+specifier)
      if (!entries.has(specifier)) {
        const id = 'dep-'+specifier.replace(/^@/,'').replaceAll('/','-')
        entries.set(specifier,{id,names:new Set()})
      }
      const {id,names} = entries.get(specifier)
      for (const spec of node.specifiers) {
        const key = spec.type === 'ImportDefaultSpecifier' ? 'default' : spec.imported?.name
        if (!key) throw Error('Review namespace import: '+specifier)
        names.add(key)
      }
      const path = posix(relative(dirname(file),join(outdir,id+'.mjs')))
      output = output.slice(0,node.source.start) + JSON.stringify(path) + output.slice(node.source.end)
    }
    if (output !== source) edits.set(file,output)
  }
  return {entries,edits}
}

// Each nested package has its own keep decision. Leave notices in place.
function prune(dir) {
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    if (entry.name === 'node_modules' || /licen[cs]e|notice|copyright|authors|patents|third.party/i.test(entry.name)) continue
    const file = join(dir,entry.name)
    if (entry.isDirectory()) {
      prune(file)
      if (!readdirSync(file).length) rmdirSync(file)
    } else if (entry.isFile()) {
      if (/\.(node|wasm|dylib|so|dll)$/.test(file)) throw Error('Review native dependency: '+file)
      unlinkSync(file)
    }
  }
}

export async function bundleDependencies(runtime) {
  const server = join(runtime,'node_modules/@paperclipai/server')
  const outdir = join(server,'bundle')
  const {entries,edits} = collect(server,outdir)
  const bundled = new Set(Object.keys(manifest(server).dependencies).filter(name=>selected.test(name)))
  for (const name of bundled) {
    if (![...entries.keys()].some(s=>s===name || s.startsWith(name+'/'))) throw Error('Missing static import for '+name)
  }
  const {keep,candidates} = partition(runtime,server,bundled)
  // Re-export only the names used by Paperclip. Splitting keeps common code
  // shared across entry points without eagerly loading every integration.
  const temp = join(server,'.entries')
  mkdirSync(temp)
  const entryPoints = []
  for (const [specifier,{id,names}] of entries) {
    const path = join(temp,id+'.mjs')
    writeFileSync(path,'export {'+[...names].join(',')+'} from '+JSON.stringify(specifier))
    entryPoints.push(path)
  }
  const result = await build({
    absWorkingDir:runtime,entryPoints,outdir,outExtension:{'.js':'.mjs'},
    bundle:true,splitting:true,platform:'node',target:'node24',format:'esm',
    // Use Node's import/require conditions even for packages with a bundler-only "module" export.
    conditions:[],minify:true,keepNames:true,legalComments:'inline',metafile:true,
    banner:{js:'import {createRequire as __pcRequire} from "node:module";const require=__pcRequire(import.meta.url),__filename=import.meta.filename;'},
    // Resolve shared packages before marking them external. This preserves
    // different versions installed at the top level and beneath the server.
    external:[...keep].filter(dir=>dir!==server).map(dir=>posix(dir)+'/*')
  })
  rmSync(temp,{recursive:true})
  for (const input of Object.keys(result.metafile.inputs)) {
    if (!input.startsWith('node_modules/')) throw Error('Unexpected bundle input: '+input)
  }
  for (const [file,source] of edits) writeFileSync(file,source)
  for (const dir of candidates) prune(dir)
  return {entryPoints:entries.size,prunedPackages:candidates.size,
    inputs:Object.keys(result.metafile.inputs).length-entries.size,
    bytes:Object.values(result.metafile.outputs).reduce((n,f)=>n+f.bytes,0)}
}
