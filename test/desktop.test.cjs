const test = require('node:test')
const assert = require('node:assert/strict')
const { navigation } = require('../app/policy.cjs')
const { environment } = require('../app/host.cjs')
const { keep } = require('../scripts/stage.mjs')
const { sliceMachO } = require('../scripts/thin.mjs')

test('only the exact server origin may load in the window', () => {
  const local = 'http://127.0.0.1:3100'
  assert.equal(navigation(local+'/ABC/issues',local),'local')
  assert.equal(navigation('https://example.org/',local),'external')
  for (const other of [local+'@example.org', 'http://127.0.0.1:3101','javascript:alert(1)','file:///tmp/x','data:text/html,test','not a URL']) {
    assert.equal(navigation(other,local),'deny')
  }
})

test('child environment is local and independent of existing deployments', () => {
  const env = environment('/data',{PATH:'/bin',DATABASE_URL:'remote',NODE_OPTIONS:'--inspect',PAPERCLIP_HOME:'/other',PAPERCLIP_BIND:'lan',AWS_SECRET_ACCESS_KEY:'secret'})
  assert.equal(env.DATABASE_URL,undefined)
  assert.equal(env.NODE_OPTIONS,undefined)
  assert.equal(env.AWS_SECRET_ACCESS_KEY,undefined)
  assert.equal(env.PAPERCLIP_BIND,undefined)
  assert.equal(env.HOST,'127.0.0.1')
  assert.equal(env.PAPERCLIP_HOME,'/data')
  assert.equal(env.ELECTRON_RUN_AS_NODE,'1')
})

test('keep only the relevant runner and preserve migrations and licenses', () => {
  const base = '@paperclipai/server/dist/vendor/paperclip-runner/bin/'
  const includes = p => keep(p,'darwin-arm64')
  for (const path of ['darwin-arm64/paperclip-runnerd','release-manifest.json']) assert.ok(includes(base+path))
  for (const path of ['linux-arm64','darwin-x64','paperclip-runnerd']) assert.ok(!includes(base+path))
  for (const path of ['x/index.js.map','x/y.d.ts','x/__tests__','@openclaw/fs-safe-linux-x64-gnu']) assert.ok(!includes(path))
  for (const path of ['x/LICENSE.md','@paperclipai/db/dist/migrations/001.sql','@paperclipai/server/ui-dist/index.html']) assert.ok(includes(path))
})

test('thin only validated Mach-O slices', () => {
  const buf = Buffer.alloc(64)
  buf.writeUInt32BE(0xcafebabe,0)
  buf.writeUInt32BE(1,4)
  buf.writeUInt32BE(0x0100000c,8)
  buf.writeUInt32BE(32,16)
  buf.writeUInt32BE(32,20)
  buf.writeUInt32LE(0xfeedfacf,32)
  buf.writeUInt32LE(0x0100000c,36)
  assert.deepEqual(sliceMachO(buf,'arm64'),buf.subarray(32))
  assert.throws(()=>sliceMachO(buf,'x64'))
  assert.throws(()=>sliceMachO(buf.subarray(0,55),'arm64'))
  assert.equal(sliceMachO(buf.subarray(32),'arm64').length,32)
})
