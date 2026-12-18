'use strict'
const {app, BrowserWindow, Menu, dialog, shell, session} = require('electron')
const {join} = require('node:path')
const {launch} = require('./host.cjs')
const {navigation} = require('./policy.cjs')

app.setName('Paperclipper')
let win, host, origin
let stopping = false
const smoke = app.commandLine.hasSwitch('paperclipper-smoke') && app.commandLine.hasSwitch('user-data-dir')
const mac = process.platform === 'darwin'
const home = join(app.getPath('userData'), 'paperclip')
const runtime = app.isPackaged ? join(process.resourcesPath,'runtime')
  : join(__dirname, '..', 'build', process.platform+'-'+process.arch, 'runtime')

async function openExternal(url) {
  if (navigation(url, origin) !== 'external' || !win) return
  const {response} = await dialog.showMessageBox(win,{
    type:'question', message:'Open this link in your browser?',
    detail:url, buttons:['Cancel','Open link'], defaultId:0, cancelId:0
  })
  if (response===1) await shell.openExternal(url)
}
function focus() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
async function fail(error) {
  if (stopping) return
  if (smoke) {
    console.error(error)
    stopping = true
    if (host) await host.close()
    app.exit(1)
    return
  }
  origin = undefined
  win?.hide()
  const {response} = await dialog.showMessageBox({
    type:'error',title:'Paperclipper',message:'The local workspace stopped',
    detail:error.message+'\n\nLogs and data are in '+home,buttons:['Quit','Show logs'],cancelId:0
  })
  if (response===1) shell.showItemInFolder(join(home,'server.log'))
  app.quit()
}

async function start() {
  const local = session.fromPartition('persist:paperclipper')
  local.setPermissionRequestHandler((_contents, _permission, callback)=>callback(false))
  local.setPermissionCheckHandler(()=>false)
  win = new BrowserWindow({
    title:'Paperclipper', width:1320, height:880, minWidth:830, minHeight:560,
    backgroundColor:'#f6f7fb', show:false,
    webPreferences:{session:local, nodeIntegration:false, sandbox:true, contextIsolation:true, webviewTag:false}
  })
  win.on('close', event=>{
    if (mac && !stopping) { event.preventDefault(); win.hide() }
  })
  win.on('closed',()=>{ win=null })
  const content = win.webContents
  content.setWindowOpenHandler(({url})=>{
    if (navigation(url,origin)==='local') void win.loadURL(url)
    else void openExternal(url)
    return {action:'deny'}
  })
  for (const event of ['will-navigate','will-redirect']) {
    content.on(event,(e,url)=>{
      if (navigation(url,origin)==='local') return
      e.preventDefault()
      if (event==='will-navigate') void openExternal(url)
    })
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac?[{role:'appMenu'}]:[]),
    {label:'Workspace', submenu:[
      {label:'Show board', accelerator:'CmdOrCtrl+1', click:()=>{ focus(); if(origin) void win.loadURL(origin) }},
      {label:'Show data folder', click:()=>shell.openPath(home)},
      {label:'Show server log', click:()=>shell.showItemInFolder(join(home,'server.log'))},
      {type:'separator'},{role:mac?'close':'quit'}]},
    {role:'editMenu'},
    {label:'View',submenu:[{role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
    {role:'windowMenu'}
  ]))
  await win.loadFile(join(__dirname,'startup.html'))
  win.show()
  host = launch({runtime, home, onCrash:code=>fail(Error('Server exit: '+code))})
  origin = await host.ready
  if (stopping) return
  await win.loadURL(origin)
  if (smoke) {
    for (let i=0; i<120; i++) {
      if (await content.executeJavaScript("document.querySelector('#root')?.childElementCount > 0")) {
        console.log('Paperclip UI mounted')
        stopping = true
        const code = await host.close()
        app.exit(code === 0 ? 0 : 1)
        return
      }
      await new Promise(resolve=>setTimeout(resolve,500))
    }
    throw Error('Paperclip UI failed to mount')
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',focus)
  app.on('activate',focus)
  app.on('window-all-closed',()=>{ if (!mac) app.quit() })
  app.on('before-quit',e=>{
    if (stopping) return
    stopping=true
    if (!host) return
    e.preventDefault()
    win?.hide()
    host.close().finally(()=>app.quit())
  })
  app.whenReady().then(start).catch(fail)
}
