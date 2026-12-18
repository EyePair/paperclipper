import { readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canMinify, minifyFiles } from './optimize.mjs'

// Only operate on the staged copy. The two Claude SDK versions are intentional:
// the desktop adapter and the server runtime have different requirements.
const cursor = '@cursor/sdk'
const claude = '@anthropic-ai/claude-agent-sdk'
const versions = new Map([
  [cursor,'1.6.1'],
  [claude,'0.3.257'],
  ['@paperclipai/server/node_modules/'+claude,'0.3.328']
])

function compactProviders(modules) {
  for (const [path,version] of versions) {
    const pkg = JSON.parse(readFileSync(join(modules,path,'package.json'),'utf8'))
    if (pkg.version !== version) throw Error('Review SDK entry points for '+path+' '+pkg.version)
  }

  // Node 24 supports require(esm). Share the original ESM chunks and retain
  // both CommonJS entry paths, package metadata and third-party notices.
  let cursorBytes = 0, claudeBytes = 0
  const cjs = join(modules,cursor,'dist/cjs')
  for (const name of readdirSync(cjs)) {
    if (!name.endsWith('.js')) continue
    const path = join(cjs,name)
    cursorBytes += statSync(path).size
    if (name === 'index.js' || name === 'sqlite.js') {
      const code = 'module.exports = require("../esm/'+name+'")\n'
      writeFileSync(path,code)
      cursorBytes -= Buffer.byteLength(code)
    } else unlinkSync(path)
  }
  // Neither Paperclip nor the ACP clients import the separate browser or
  // bridge entry points. Keep the Node SDK and provider commands byte-exact.
  for (const path of versions.keys()) {
    if (path === cursor) continue
    for (const name of ['browser-sdk.js','bridge.mjs']) {
      const file = join(modules,path,name)
      claudeBytes += statSync(file).size
      unlinkSync(file)
    }
  }
  return {cursorBytes,claudeBytes}
}

export function minification(path, size) {
  const pkg = path.split('node_modules/').at(-1)
  if (size < 256 || !/\.[cm]?js$/.test(pkg) ||
      /^(?:@paperclipai|@cursor|@openai|@embedded-postgres|acpx|@anthropic-ai\/claude-agent-sdk|@agentclientprotocol\/(?:codex-acp|claude-agent-acp))\//.test(pkg) ||
      /\/(?:vendor|ui-dist)\//.test(pkg)) return
  // Limit syntax and identifier minification to reviewed ESM libraries.
  if (!pkg.endsWith('.cjs') && (/^(?:zod|drizzle-orm|three|@agentclientprotocol\/sdk)\//.test(pkg)
      || (pkg.startsWith('@anthropic-ai/sdk/') && pkg.endsWith('.mjs')))) return 'full'
  // Larger files were already processed by optimize(), except for these SDKs.
  if (!canMinify(path,size)) return 'whitespace'
}

export async function compactDependencies(modules) {
  const {cursorBytes,claudeBytes} = compactProviders(modules)
  const saved = {cursorCommonJS:cursorBytes,claudeExtras:claudeBytes,dependencyJS:0,protocolSchemas:0}
  const pending = []
  function visit(dir) {
    for (const entry of readdirSync(join(modules,dir),{withFileTypes:true})) {
      const path = dir+entry.name
      if (entry.isDirectory()) visit(path+'/')
      if (!entry.isFile()) continue
      const file = join(modules,path)
      if (/(^|\/)@agentclientprotocol\/sdk\/schema\/.*\.json$/.test(path)) {
        const input = readFileSync(file,'utf8')
        const code = JSON.stringify(JSON.parse(input))
        writeFileSync(file,code)
        saved.protocolSchemas += Buffer.byteLength(input)-Buffer.byteLength(code)
      } else if (/\.[cm]?js$/.test(path)) {
        const mode = minification(path,statSync(file).size)
        if (mode) pending.push({file,full:mode === 'full'})
      }
    }
  }
  visit('')
  saved.dependencyJS = await minifyFiles(pending)
  return saved
}
