// Runs under Electron's Node runtime, outside the renderer and main process.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const keyPath = join(process.env.PAPERCLIP_HOME, 'agent-jwt.key')
if (!existsSync(keyPath)) writeFileSync(keyPath, randomBytes(48).toString('hex'), {mode:0o600, flag:'wx'})
process.env.PAPERCLIP_AGENT_JWT_SECRET = readFileSync(keyPath, 'utf8').trim()
let stopping = false
let instance
async function stop() {
  stopping = true
  if (!instance) return
  const current = instance
  instance = null
  try {
    await current.shutdown()
    process.exit(0)
  } catch (error) {
    console.error(error)
    process.exit(1)
  }
}
process.on('message', data => { if (data === 'stop') void stop() })
process.once('disconnect', stop)
try {
  const {startServer} = await import('./node_modules/@paperclipai/server/dist/index.js')
  instance = await startServer()
  if (stopping) await stop()
  else if (instance.host !== '127.0.0.1') {
    console.error('Refusing non-loopback listener')
    await stop()
  } else process.send({type:'ready', port:instance.listenPort})
} catch (error) {
  console.error(error)
  process.exit(1)
}
