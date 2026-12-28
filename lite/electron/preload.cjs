// For the title bar and the own pages only. The server's page has no preload.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("shell", { call: (cmd, args) => ipcRenderer.invoke("shell", cmd, args) });
