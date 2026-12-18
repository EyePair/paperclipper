import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { strict as assert } from 'node:assert'
import { launch } from '../app/host.cjs'
import { runtime } from './stage.mjs'

const home = mkdtempSync(join(tmpdir(),'paperclipper smoke '))
const executable = process.env.PAPERCLIPPER_EXECUTABLE
let success = false
try {
  for (const pass of [1,2]) {
    const host = launch({home, runtime:process.env.PAPERCLIPPER_RUNTIME || runtime, executable})
    try {
      const url = await host.ready
      const ui = await fetch(url)
      assert.ok(ui.ok)
      const html = await ui.text()
      const asset = html.match(/src="([^"]+\.js)"/)?.[1]
      assert.ok(asset, 'Expected built Paperclip UI')
      assert.ok((await fetch(new URL(asset,url))).ok)
      const api = url+'/api/companies'
      if (pass===1) {
        const response = await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Origin:url},
          body:JSON.stringify({name:'Smoke Test'})})
        if (!response.ok) throw Error('Create failed: '+await response.text())
      }
      const companies = await (await fetch(api)).json()
      assert.ok(companies.some(c=>c.name==='Smoke Test'))
      console.log('Pass',pass, 'verified health, UI, assets and workspace at', url)
    } catch (error) {
      console.error(readFileSync(host.log,'utf8').slice(-2600))
      throw error
    } finally {
      assert.equal(await host.close(),0,'Server did not exit cleanly')
    }
  }
  success = true
} finally {
  if (success) rmSync(home,{force:true,recursive:true})
  else console.error('Test data retained at',home)
}
