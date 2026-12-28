// The page's only two doors: the app's commands (the shape @tauri-apps/api uses) and messages both ways.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('__TAURI_INTERNALS__', {
  invoke: async (cmd, args, options) => {
    const r = await ipcRenderer.invoke('req', cmd, args, options?.headers?.key)
    if ('err' in r) throw r.err
    return r.ok
  },
})
contextBridge.exposeInMainWorld('host', {
  emit: (name, data) => ipcRenderer.send('ev', name, data),
  on: f => ipcRenderer.on('do', (_e, name, data) => f(name, data)),
})
