import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(process.argv[2],'node_modules')
const server = join(root,'@paperclipai/server')
const dir = join(server,'bundle')
const modules = new Map()
for (const name of readdirSync(dir)) {
  if (name.startsWith('dep-')) modules.set(name,await import(pathToFileURL(join(dir,name))))
}

// Validate the real factories and shared modules without sending any requests.
for (const [provider, factory] of [['openai','createOpenAI'],['anthropic','createAnthropic']]) {
  const create = modules.get('dep-ai-sdk-'+provider+'.mjs')[factory]
  assert.equal(create({apiKey:'unused'})('offline').modelId,'offline')
}
const {S3Client} = modules.get('dep-aws-sdk-client-s3.mjs')
const client = new S3Client({region:'us-east-1', credentials:{accessKeyId:'unused',secretAccessKey:'unused'}})
assert.equal(await client.config.region(),'us-east-1')
client.destroy()
const chat = modules.get('dep-chat.mjs')
assert.equal(chat.stringifyMarkdown(chat.parseMarkdown('**Hello**')).trim(),'**Hello**')
console.log('Verified',modules.size,'bundled entry points and offline client initialization')

// Exercise both module loaders under the packaged Electron runtime.
const load = path => import(pathToFileURL(path))
const local = createRequire(join(process.argv[2],'server.mjs'))
assert.equal(local('@cursor/sdk').Agent,(await load(join(root,'@cursor/sdk/dist/esm/index.js'))).Agent)
assert.equal(typeof local('@cursor/sdk/agent').Cursor,'function')
assert.equal(typeof local('@cursor/sdk/sqlite').SqliteLocalAgentStore,'function')
for (const base of [root,join(server,'node_modules')]) {
  const sdk = await load(join(base,'@anthropic-ai/claude-agent-sdk/sdk.mjs'))
  assert.equal(typeof sdk.query,'function')
  assert.equal(typeof (await load(join(base,'@agentclientprotocol/sdk/dist/acp.js'))).AgentSideConnection,'function')
}
for (const adapter of ['cursor-cloud','claude-local','codex-local']) {
  const mod = await load(join(root,'@paperclipai/adapter-'+adapter+'/dist/server/index.js'))
  assert.equal(typeof mod.execute,'function')
}
const profiles = await load(join(server,'dist/vendor/paperclip-runner/drivers/acpx/generated-profiles.js'))
for (const name of ['claude','codex']) {
  const profile = profiles.QUALIFIED_ACPX_PROFILE_DATA[name]
  const command = join(server,'node_modules',profile.agentServerPackage,'dist/index.js')
  const digest = createHash('sha256').update(readFileSync(command)).digest('hex')
  assert.equal('sha256:'+digest,profile.commandDigest,name+' launcher integrity')
}
console.log('Verified provider SDKs, desktop adapters and Claude/Codex launcher hashes')
