import { makeIcon } from './icon.mjs'
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { root, runtime, build, target, bytes } from './stage.mjs'

const [platform, arch] = target.split('-')
const pkg = JSON.parse(readFileSync(join(root,'package.json')))
const version = pkg.devDependencies.electron
const shell = join(build, 'shell')
const out = join(root,'out')
const mac = platform === 'darwin'
const appName = pkg.productName
const binName = appName+'.app'
const res = mac ? join(binName,'Contents','Resources') : 'resources'
if (!existsSync(join(runtime,'server.mjs'))) throw Error('Run npm run stage for '+target+' first')
const electronZipDir = process.env.PAPERCLIPPER_ELECTRON_CACHE
if (electronZipDir) {
  const name = 'electron-v'+version+'-'+target+'.zip'
  const sums = JSON.parse(readFileSync(join(root,'node_modules/electron/checksums.json')))
  const sha = createHash('sha256').update(readFileSync(join(electronZipDir,name))).digest('hex')
  if (sums[name] !== sha) throw Error('Invalid Electron ZIP checksum')
}
rmSync(shell,{force:true,recursive:true})
mkdirSync(shell,{recursive:true})
for (const file of ['app','LICENSE','PAPERCLIP-LICENSE']) cpSync(join(root,file),join(shell,file),{recursive:true})
delete pkg.devDependencies
delete pkg.scripts
writeFileSync(join(shell,'package.json'),JSON.stringify(pkg))
const [dir] = await packager({
  dir:shell, out, platform, arch, electronVersion:version, electronZipDir, name:appName,
  icon:mac && process.platform==='darwin' ? await makeIcon(runtime,join(build,'Paperclipper.icns')) : undefined,
  appBundleId:'com.eyepair.paperclipper', appCategoryType:'public.app-category.developer-tools',
  overwrite:true, asar:true, prune:false, tmpdir:false,
  // fs.cp defaults to absolute symlink targets, which would break PG on a second Mac.
  extraResource:[], afterCopyExtraResources:[async ({buildPath})=>{
    cpSync(runtime,join(buildPath,res,'runtime'),{recursive:true,verbatimSymlinks:true})
  }]
})
const resources = join(dir,res)
if (!existsSync(join(resources,'runtime','server.mjs'))) throw Error('Missing packaged server')
for (const name of ['LICENSE','LICENSES.chromium.html']) {
  if (existsSync(join(dir,name))) cpSync(join(dir,name),join(resources,'Electron-'+name))
}
const product = mac ? join(dir,binName) : dir
const report = JSON.parse(readFileSync(join(build,'sizes.json')))
report.appBytes = bytes(product)
const filename = appName+'-'+pkg.version+'-'+target
if (mac && process.platform === 'darwin') {
  // Local development identity only. No Apple account or publishing credentials.
  execFileSync('codesign',['--force','--deep','--sign','-',product],{stdio:'inherit'})
  execFileSync('codesign',['--verify','--deep','--strict',product],{stdio:'inherit'})
  const disk = join(build,'disk')
  rmSync(disk,{recursive:true,force:true})
  mkdirSync(disk)
  execFileSync('ditto',[product,join(disk,binName)])
  symlinkSync('/Applications',join(disk,'Applications'))
  const dmg = join(out,filename+'.dmg')
  execFileSync('hdiutil',['create','-ov','-volname',appName,'-format','UDZO','-srcfolder',disk,dmg],{stdio:'inherit'})
  report.installerBytes = lstatSync(dmg).size
  report.sha256 = createHash('sha256').update(readFileSync(dmg)).digest('hex')
}
writeFileSync(join(out,filename+'.json'),JSON.stringify(report,null,2)+'\n')
console.log(product, report)
