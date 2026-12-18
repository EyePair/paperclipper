const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } = require('node:fs')
const { join, dirname } = require('node:path')
const { pathToFileURL } = require('node:url')
const { tmpdir } = require('node:os')
const { compactDependencies, minification } = require('../scripts/compact-dependencies.mjs')
const { bytes } = require('../scripts/stage.mjs')

test('minify reviewed libraries while excluding the server, native files and provider commands',()=>{
  const nested = '@paperclipai/server/node_modules/'
  assert.equal(minification(nested+'@agentclientprotocol/sdk/dist/acp.js',12000),'full')
  assert.equal(minification('zod/index.cjs',1200),'whitespace')
  assert.equal(minification('lib/index.js',700),'whitespace')
  for (const file of ['@agentclientprotocol/codex-acp/dist/index.js','@agentclientprotocol/claude-agent-acp/dist/index.js',
    '@cursor/sdk/dist/esm/index.js','@anthropic-ai/claude-agent-sdk/sdk.mjs','acpx/dist/index.js',
    '@paperclipai/server/bundle/dep-ai.mjs','lib/native.node','lib/assets.wasm']) {
    for (const size of [600,13000]) assert.equal(minification(nested+file,size),undefined,file)
  }
})

test('retain SDK behavior, license files and schema values while accounting for net savings',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'paperclipper compact '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  function put(path,data) {
    const file = join(dir,path)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,data)
    return file
  }
  put('@cursor/sdk/package.json','{"version":"1.6.1","type":"module"}')
  const cjs = '@cursor/sdk/dist/cjs/'
  put(cjs+'package.json','{"type":"commonjs"}')
  put(cjs+'chunk.js',' '.repeat(500))
  put(cjs+'chunk.js.LICENSE.txt','notice')
  for (const name of ['index.js','sqlite.js']) {
    put(cjs+name,' '.repeat(500))
    put('@cursor/sdk/dist/esm/'+name,'export const source="esm"')
  }
  const sdk = '@anthropic-ai/claude-agent-sdk/'
  for (const [prefix,version] of [['','0.3.257'],['@paperclipai/server/node_modules/','0.3.328']]) {
    put(prefix+sdk+'package.json',JSON.stringify({version}))
    for (const file of ['browser-sdk.js','bridge.mjs','sdk.mjs']) put(prefix+sdk+file,'sample')
  }
  const schema = put('@agentclientprotocol/sdk/schema/schema.json','{ "title": "a  b" }')
  const file = put('zod/example.mjs','/*! notice */\n'+' '.repeat(500)+'export function getResult(inputValue) { return inputValue + 1 }')
  const before = bytes(dir)
  const saved = await compactDependencies(dir)
  assert.equal(Object.values(saved).reduce((a,b)=>a+b),before-bytes(dir))
  assert.ok(Object.values(saved).every(n=>n>0))
  assert.equal(require(join(dir,cjs,'index.js')).source,'esm')
  assert.equal(require(join(dir,cjs,'sqlite.js')).source,'esm')
  assert.equal(existsSync(join(dir,cjs,'chunk.js')),false)
  assert.equal(readFileSync(join(dir,cjs,'chunk.js.LICENSE.txt'),'utf8'),'notice')
  assert.equal(readFileSync(join(dir,sdk,'sdk.mjs'),'utf8'),'sample')
  assert.equal(JSON.parse(readFileSync(schema)).title,'a  b')
  const mod = await import(pathToFileURL(file))
  assert.equal(mod.getResult.name,'getResult')
  assert.equal(mod.getResult(41),42)
  assert.match(readFileSync(file,'utf8'),/notice/)
  put('@cursor/sdk/package.json','{"version":"next"}')
  await assert.rejects(compactDependencies(dir),/Review SDK entry points/)
})
