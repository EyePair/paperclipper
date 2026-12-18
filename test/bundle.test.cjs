const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, renameSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { tmpdir } = require('node:os')
const { bundleDependencies } = require('../scripts/bundle.mjs')

function fixture(t, source) {
  const root = mkdtempSync(join(tmpdir(),'paperclipper bundle '))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const runtime = join(root,'runtime')
  function pkg(parent,name,dependencies,code) {
    const dir = join(parent,'node_modules',name)
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,'package.json'),JSON.stringify({name,type:'module',main:'index.js',dependencies}))
    writeFileSync(join(dir,'index.js'),code)
    return dir
  }
  const server = pkg(runtime,'@paperclipai/server',{ai:'1',shared:'1',other:'1'},'')
  mkdirSync(join(server,'dist'))
  writeFileSync(join(server,'dist/index.js'),source)
  const ai = pkg(runtime,'ai',{shared:'1',helper:'1'},'import { value } from "shared"; import plus from "helper"; export const result=plus(value)')
  writeFileSync(join(ai,'LICENSE'),'notice')
  pkg(runtime,'helper',{},'export default n=>n+1')
  pkg(runtime,'other',{shared:'1'},'export * from "shared"')
  pkg(runtime,'shared',{},'export const value=40')
  pkg(server,'shared',{},'export const value=1')
  return {runtime,server,ai}
}

test('bundle static imports, retain notices and resolve shared dependencies after relocation', async t=>{
  const {runtime,ai} = fixture(t,'import { result as count } from "ai"; import { value } from "shared"; export default value+count')
  const report = await bundleDependencies(runtime)
  assert.equal(report.entryPoints,1)
  assert.equal(report.prunedPackages,2)
  assert.ok(existsSync(join(ai,'LICENSE')))
  assert.ok(!existsSync(join(ai,'index.js')))
  assert.ok(!existsSync(join(runtime,'node_modules/helper/index.js')))
  const moved = runtime+' relocated'
  renameSync(runtime,moved)
  const mod = await import(pathToFileURL(join(moved,'node_modules/@paperclipai/server/dist/index.js')))
  assert.equal(mod.default,42)
})

test('stop before pruning when the server switches a package to dynamic loading', async t=>{
  const {runtime,ai} = fixture(t,'export const load = () => import("ai")')
  await assert.rejects(bundleDependencies(runtime),/Missing static import/)
  assert.ok(existsSync(join(ai,'index.js')))
})
