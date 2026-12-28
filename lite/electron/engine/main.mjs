// Obsydyn's call engine (Linux): the second role of the Chromium shell. Started by Obsydyn for a call, a party or
// a file transfer, with its stdin and stdout as the only way in and out. One hidden window with our own bundled
// page, no port, no remote address. When the pipe closes, microphone and camera are off and it is gone.
import { createReadStream } from 'node:fs'
import { app, BrowserWindow, desktopCapturer, ipcMain, session } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { frame, reader } from './pipe.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const page = join(here, 'page', 'index.html')
const own = pathToFileURL(page).href
const folder = pathToFileURL(join(here, 'page') + '/').href

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

let win = null
/** the pipe is over: the window goes first (that closes microphone and camera), then the program */
function leave() {
  setTimeout(() => process.exit(0), 700)
  win?.destroy()
  win = null
  app.exit(0)
}

const waiting = new Map()
let count = 0
let ready = false
const early = []
const write = v => {
  const line = frame(v)
  if (line) process.stdout.write(line)
  return !!line
}
const feed = reader(v => {
  if (v.t === 'res') {
    waiting.get(v.id)?.('err' in v ? { err: v.err } : { ok: v.ok })
    waiting.delete(v.id)
  } else if (v.t === 'do') {
    if (ready) win?.webContents.send('do', v.name, v.data)
    else early.push(v)
  }
}, leave)
// Electron's process.stdin reports its end at once on Windows (only the test stand-in runs there): read the handle
const input = process.platform === 'win32' ? createReadStream('', { fd: 0 }) : process.stdin
input.on('data', feed)
input.on('end', leave)
input.on('close', leave)
input.on('error', leave)
process.stdout.on('error', leave)

const mine = e => e.senderFrame === win?.webContents.mainFrame && e.senderFrame?.url === own

// stored pieces cross the pipe as base64 and reach the page as bytes, as inside the app
ipcMain.handle('req', async (e, cmd, args, key) => {
  if (!mine(e)) return { err: 'unknown' }
  if (cmd === 'chat_store_put') args = { key, bytes: Buffer.from(args).toString('base64') }
  const id = ++count
  const answer = new Promise(res => waiting.set(id, res))
  if (!write({ t: 'req', id, cmd, args })) { waiting.delete(id); return { err: 'message' } }
  const r = await answer
  if (cmd === 'chat_store_get' && 'ok' in r) return { ok: new Uint8Array(Buffer.from(r.ok.bytes, 'base64')).buffer }
  return r
})
ipcMain.on('ev', (e, name, data) => {
  if (!mine(e)) return
  if (name === 'ready') {
    ready = true
    for (const v of early.splice(0)) win.webContents.send('do', v.name, v.data)
  }
  write({ t: 'ev', name, data })
})

app.on('window-all-closed', leave)
app.whenReady().then(async () => {
  const s = session.defaultSession
  const media = ['media', 'display-capture', 'speaker-selection']
  s.setPermissionRequestHandler((wc, permission, callback, details) =>
    callback(wc === win?.webContents && media.includes(permission) && details.requestingUrl === own))
  s.setPermissionCheckHandler((wc, permission) => wc === win?.webContents && media.includes(permission))
  // nothing but the page's own files is ever loaded (calls themselves do not pass here)
  s.webRequest.onBeforeRequest((d, callback) => callback({ cancel: !(d.url.startsWith(folder) || /^(blob|data|devtools):/.test(d.url)) }))
  // on Wayland the system's own picker (PipeWire portal) is what answers getSources; under X11 (game mode) there
  // is none and the screen is taken
  s.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then(list => callback(list[0] ? { video: list[0] } : {}))
      .catch(() => callback({}))
  })
  win = new BrowserWindow({
    show: false,
    webPreferences: { preload: join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('will-redirect', e => e.preventDefault())
  win.webContents.on('render-process-gone', leave)
  await win.loadFile(page)
}).catch(leave)
