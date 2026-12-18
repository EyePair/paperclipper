import { strict as assert } from 'node:assert'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = join(process.argv[2],'node_modules/@paperclipai/server/bundle')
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
