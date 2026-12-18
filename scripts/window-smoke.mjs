import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

const home = mkdtempSync(join(tmpdir(),'paperclipper window '))
const app = spawn(process.argv[2],['--user-data-dir='+home,'--paperclipper-smoke'],{
  stdio:'inherit',timeout:240000,killSignal:'SIGKILL'
})
const [code, signal] = await once(app,'exit')
assert.equal(code,0,'Desktop smoke failed ('+(signal||code)+')')
rmSync(home,{recursive:true,force:true})
