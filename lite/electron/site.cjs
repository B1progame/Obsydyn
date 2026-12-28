// Runs before the server's page. It gives the page nothing: it only starts Lite's own script (init.js) in it,
// which the main process hands out for the saved server only.
const { ipcRenderer, webFrame } = require("electron");
const source = ipcRenderer.sendSync("init");
if (source) void webFrame.executeJavaScript(source);
