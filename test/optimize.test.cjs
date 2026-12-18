const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { removal, canMinify, optimize } = require('../scripts/optimize.mjs')

test('stage the Node variants for the target CPU and keep runtime files and notices', () => {
  const remove = path => removal(path,'darwin-arm64')
  for (const [file,reason] of [
    ['zod/src/index.ts','typescript'], ['three/build/three.webgpu.js','three'],
    ['lib/docs/index.md','docs'], ['lib/examples/demo.js','docs'], ['lib/HISTORY.md','docs'],
    ['lib/prebuilds/darwin-x64/lib.bare','foreignPrebuilds'],
    ['@cursor/sdk/dist/bundled/index.js','cursorBun'],
    ['@opentelemetry/api/build/esnext/index.js','telemetryEsnext']
  ]) assert.equal(remove(file),reason,file)
  for (const path of [
    'lib/prebuilds/darwin-arm64/lib.bare','three/build/three.module.js',
    'three/build/three.core.js','three/build/three.cjs','three/package.json',
    'three/examples/LICENSE','lib/docs/NOTICE.txt','@cursor/sdk/dist/esm/index.js',
    '@cursor/sdk/dist/cjs/index.js','@opentelemetry/api/build/src/index.js',
    'jsdom/lib/generated/idl/History.js','@paperclipai/db/dist/migrations/001.sql',
    '@paperclipai/server/templates/entry.ts','@embedded-postgres/darwin-arm64/native/lib/libicudata.77.1.dylib'
  ]) assert.equal(remove(path),undefined,path)
  for (const path of ['@paperclipai/server/ui-dist/index.js','pkg/vendor/runner.cjs','@cursor/sdk/dist/esm/index.js']) {
    assert.equal(canMinify(path,9000),false,path)
  }
})

test('compact staged JS while preserving module behavior, legal comments and byte accounting', async t => {
  const dir = mkdtempSync(join(tmpdir(),'paperclipper-stage-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'module.cjs')
  const src = '/*! sample notice */\n' + ' '.repeat(8100) + 'module.exports = function example() { return "✓" }'
  writeFileSync(file,src)
  writeFileSync(join(dir,'source.ts'),'demo')
  const saved = await optimize(dir,'darwin-arm64')
  const output = readFileSync(file,'utf8')
  assert.equal(existsSync(join(dir,'source.ts')),false)
  assert.equal(saved.typescript,4)
  assert.ok(saved.javascript > 8000)
  assert.equal(saved.javascript,Buffer.byteLength(src)-Buffer.byteLength(output))
  assert.match(output,/sample notice/)
  assert.equal(require(file).name,'example')
  assert.equal(require(file)(),'✓')
})
