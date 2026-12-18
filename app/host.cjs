'use strict'
const { fork } = require('node:child_process')
const { join, delimiter } = require('node:path')
const { homedir } = require('node:os')
const { openSync, closeSync, mkdirSync, existsSync, renameSync, readdirSync } = require('node:fs')
const { setTimeout: wait } = require('node:timers/promises')

function environment(home, base = process.env) {
  // Don't inherit a developer's deployment, DATABASE_URL or NODE_OPTIONS.
  const env = {}
  for (const [k,v] of Object.entries(base)) {
    if (/^(home|user|logname|lang|lc_\w+|tmpdir|tmp|temp|appdata|localappdata|systemroot|windir|comspec|pathext|userprofile|programfiles|ssh_auth_sock|xdg_\w+|https?_proxy|no_proxy|ssl_cert_file)$/i.test(k)) env[k] = v
  }
  const paths = (base.PATH || base.Path || '').split(delimiter).filter(Boolean)
  if (process.platform !== 'win32') {
    paths.push('/opt/homebrew/bin','/usr/local/bin',join(homedir(),'.local','bin'),join(homedir(),'.bun','bin'))
  }
  return Object.assign(env,{
    PATH: [...new Set(paths)].join(delimiter),
    ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production',
    PAPERCLIP_HOME: home, PAPERCLIP_CONFIG: join(home,'instances','default','config.json'),
    PAPERCLIP_DEPLOYMENT_MODE: 'local_trusted', PAPERCLIP_MIGRATION_AUTO_APPLY:'true',
    PAPERCLIP_OPEN_ON_LISTEN:'false', PAPERCLIP_TELEMETRY_DISABLED:'1',
    HOST:'127.0.0.1', PORT:'3100', SERVE_UI:'true'
  })
}

function providerPaths(runtime) {
  const target = process.platform+'-'+process.arch
  const packages = join(runtime,'node_modules')
  const claude = join(packages,'@anthropic-ai','claude-agent-sdk-'+target)
  const vendor = join(packages,'@openai','codex-'+target,'vendor')
  const dirs = [claude]
  if (existsSync(vendor)) {
    for (const triple of readdirSync(vendor)) {
      dirs.push(join(vendor,triple,'bin'),join(vendor,triple,'codex-path'))
    }
  }
  return dirs.filter(existsSync)
}

function launch({runtime, home, executable = process.execPath, onCrash = () => {}}) {
  mkdirSync(home, {recursive:true, mode:0o700})
  const log = join(home, 'server.log')
  if (existsSync(log)) renameSync(log, log+'.previous')
  const env = environment(home)
  env.PATH = [...providerPaths(runtime),env.PATH].join(delimiter)
  const fd = openSync(log,'a',0o600)
  let child
  try {
    child = fork(join(runtime,'server.mjs'), [], {
      execPath: executable, execArgv:[], cwd:home, env,
      stdio:['ignore',fd,fd,'ipc'], windowsHide:true
    })
  } finally { closeSync(fd) }
  let closing, started = false, ended = false
  const exit = new Promise(resolve => child.once('close', (code,signal) => {
    ended = true
    resolve(code)
    if (started && !closing) onCrash(code ?? signal)
  }))
  const ready = new Promise((resolve,reject) => {
    const timer = setTimeout(()=>reject(Error('Server startup timed out')),180000)
    timer.unref()
    child.once('error',reject)
    child.once('close',(code,signal)=>{
      clearTimeout(timer)
      reject(Error('Local server exited during startup ('+(code ?? signal)+')'))
    })
    child.once('message', async message => {
      try {
        if (message?.type !== 'ready' || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535)
          throw Error('Invalid local server response')
        const url = 'http://127.0.0.1:'+message.port
        for (let attempt=0;attempt<120&&!ended&&!closing;attempt++) {
          const response = await fetch(url+'/api/health',{redirect:'error',signal:AbortSignal.timeout(6000)})
          const health = await response.json()
          if (response.ok && health.status === 'ok' && health.deploymentMode === 'local_trusted') {
            clearTimeout(timer)
            started = true
            return resolve(url)
          }
          if (health.status !== 'starting') throw Error('Local server reported unexpected health: '+health.status)
          await wait(500)
        }
        reject(Error('Local server did not become ready'))
      } catch (error) { reject(error) }
    })
  })
  function close() {
    return closing ??= (async () => {
      if (!ended && child.connected) child.send('stop', () => {})
      const timer = setTimeout(() => { if (!ended) child.kill('SIGTERM') }, 30000)
      const force = setTimeout(() => { if (!ended) child.kill('SIGKILL') }, 45000)
      try { return await exit } finally { clearTimeout(timer); clearTimeout(force) }
    })()
  }
  return {ready,close,log}
}
module.exports = {launch,environment,providerPaths}
