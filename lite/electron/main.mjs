// Obsydyn Lite on Linux: a Chromium shell (WebKitGTK cannot be relied on for calls), with the same
// welcome page, address rules, tray and limits as the Windows program. Nothing of a message or call is logged.
import { app, BaseWindow, WebContentsView, Menu, dialog, Tray, Notification, clipboard, desktopCapturer, globalShortcut, ipcMain, session, shell, nativeImage } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { ALLOWED, gate, loadWatch, mailStep, newer, sameServer, shareSource, webLink } from "./rules.mjs";
import { badge } from "./badge.mjs";
import { serve, socketPath } from "./handoff.mjs";
import { randomUUID } from "node:crypto";
// filled in below, once it is known where the shared files are
let speech;

const here = import.meta.dirname;
const web = app.isPackaged ? join(app.getAppPath(), "web") : join(here, "..", "web");
// only from a source folder: a test server on this computer and its own data folder
const dev = !app.isPackaged && !!process.env.OBSYDYN_LITE_DEV;
if (dev && process.env.OBSYDYN_LITE_DATA) app.setPath("userData", process.env.OBSYDYN_LITE_DATA);
const NAME = "Obsydyn Lite", BAR = 44, DARK = "#07080d";
const flatpak = !!process.env.FLATPAK_ID;
// Steam's game mode has no tray: closing must close
const gameMode = /gamescope/i.test(process.env.XDG_CURRENT_DESKTOP ?? "");
const initScript = () => readFileSync(join(here, app.isPackaged ? "init.js" : "../src-tauri/src/init.js"), "utf8");

app.setName(NAME);
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.commandLine.appendSwitch("ozone-platform-hint", "auto");
// a test run: fake camera and microphone, and nothing that appears on the screen
if (dev) app.commandLine.appendSwitch("use-fake-device-for-media-stream");
if (!app.requestSingleInstanceLock()) app.quit();

let win, ui, site, tray, page = "welcome", muted = false, update = "", quitting = false;
const file = () => join(app.getPath("userData"), "settings.json");
let settings = { origin: "", bounds: null, maximized: false, tray: true, trayTold: false, dnd: false, shortcut: false, lang: "" };
const change = (part) => {
  Object.assign(settings, part);
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(file(), JSON.stringify(settings, null, 2));
};
const nav = gate(() => settings.origin, dev);

/** The list to choose a screen or window from (X11 has no picker of its own). Closing it shares nothing. */
const pickSource = (sources) => new Promise((done) => {
  let picked = null, screens = 0;
  const items = sources.map((s, i) => ({
    label: s.id.startsWith("screen:") ? `${say("Bildschirm", "Screen")} ${++screens}` : s.name.slice(0, 60).replaceAll("&", "&&"),
    click: () => { picked = i; },
  }));
  Menu.buildFromTemplate([{ label: say("Was möchtest du teilen?", "What do you want to share?"), enabled: false }, ...items,
    { type: "separator" }, { label: say("Abbrechen", "Cancel") }])
    .popup({ window: win, callback: () => setTimeout(() => done(picked), 100) });
});
const say = (d, e) => speech.word(language(), d, e);
const language = () => speech.pick(settings.lang, [app.getLocale()]);
const note = (body) => { if (!dev && !settings.dnd && Notification.isSupported()) { const n = new Notification({ title: NAME, body, silent: true, icon: join(web, "logo.png") }); n.on("click", open); n.show(); } };

const browser = (url) => {
  if (!webLink(url)) return;
  // a test run only notes it
  if (dev && process.env.OBSYDYN_LITE_OPENED) appendFileSync(process.env.OBSYDYN_LITE_OPENED, url + "\n");
  else void shell.openExternal(url);
};

function layout() {
  const { width, height } = win.getContentBounds();
  ui.setBounds({ x: 0, y: 0, width, height });
  site?.setBounds({ x: 0, y: BAR, width, height: Math.max(1, height - BAR) });
}
function show(next) {
  page = next === "link" ? "welcome" : next;
  site?.setVisible(next === "site" && !asking && !inMenu);
  void ui.webContents.executeJavaScript(`window.show && window.show(${JSON.stringify(next)})`).catch(() => {});
}
function open() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

function load(url) {
  if (!site) {
    site = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false, partition: "persist:server", preload: join(here, "site.cjs") } });
    site.setBackgroundColor(DARK);
    site.setVisible(false);
    win.contentView.addChildView(site);
    layout();
    const c = site.webContents;
    const stay = (event, target) => {
      if (!nav.stops(target, event.isMainFrame)) return;
      event.preventDefault();
      browser(target);
    };
    c.on("will-navigate", stay);
    c.on("will-redirect", stay);
    c.setWindowOpenHandler(({ url: target }) => { browser(target); return { action: "deny" }; });
    c.on("will-attach-webview", (e) => e.preventDefault());
    c.on("dom-ready", () => { if (muted) mute(true); });
    c.on("context-menu", (_e, p) => contextMenu(c, p));
    // F10 opens the shell's menu; the page never sees it
    c.on("before-input-event", (e, input) => {
      if (input.type !== "keyDown" || input.key !== "F10") return;
      e.preventDefault();
      void ui.webContents.executeJavaScript("window.openMenu && window.openMenu()").catch(() => {});
    });
    const loading = loadWatch();
    c.on("did-start-navigation", (e) => loading.started(e.isMainFrame, e.isSameDocument));
    c.on("did-finish-load", () => { nav.loaded(); if (loading.finished()) show("site"); });
    c.on("did-fail-load", (_e, code, _d, _u, isMain) => { if (loading.failed(isMain, code)) show("offline"); });
  }
  void site.webContents.loadURL(url).catch(() => {});
}

// Chromium in Electron has no menu of its own: one for text fields, selected text, links and pictures
function contextMenu(c, p) {
  const items = [];
  if (p.isEditable) items.push({ label: say("Ausschneiden", "Cut"), role: "cut" }, { label: say("Kopieren", "Copy"), role: "copy" }, { label: say("Einfügen", "Paste"), role: "paste" }, { label: say("Alles auswählen", "Select all"), role: "selectAll" });
  else if (p.selectionText) items.push({ label: say("Kopieren", "Copy"), role: "copy" });
  if (p.linkURL && webLink(p.linkURL)) items.push({ label: say("Link kopieren", "Copy link"), click: () => clipboard.writeText(p.linkURL) });
  if (p.mediaType === "image") items.push({ label: say("Bild kopieren", "Copy picture"), click: () => c.copyImageAt(p.x, p.y) }, { label: say("Bild speichern", "Save picture"), click: () => c.downloadURL(p.srcURL) });
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
}

let unread = 0;
function showUnread(n) {
  if (n === unread) return;
  unread = n;
  // Linux desktops that show a number on the launcher; others ignore it
  app.setBadgeCount(n);
  if (process.platform === "win32") win.setOverlayIcon(n ? nativeImage.createFromBitmap(badge(n), { width: 32, height: 32 }) : null, n ? String(n) : "");
  tray?.setToolTip(n ? `${NAME} (${n})` : NAME);
  // a test run only notes it
  if (dev && process.env.OBSYDYN_LITE_UNREAD) appendFileSync(process.env.OBSYDYN_LITE_UNREAD, n + "\n");
}

function forget() {
  change({ origin: "" });
  if (site) { win.contentView.removeChildView(site); site.webContents.close(); site = undefined; }
  show("welcome");
  open();
}

const autostartFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "autostart", "obsydyn-lite.desktop");
function setAutostart(on) {
  if (!on) return rmSync(autostartFile(), { force: true });
  const exe = process.env.APPIMAGE || process.execPath;
  mkdirSync(dirname(autostartFile()), { recursive: true });
  writeFileSync(autostartFile(), `[Desktop Entry]\nType=Application\nName=${NAME}\nExec="${exe}" --tray\nX-GNOME-Autostart-enabled=true\n`);
}

function mute(on) {
  muted = on;
  void site?.webContents.executeJavaScript(`window.__lite && window.__lite.mute(${!!on})`).catch(() => {});
  rebuild();
}
function shortcut(on) {
  globalShortcut.unregisterAll();
  if (on) globalShortcut.register("Control+Alt+M", () => mute(!muted));
}

// one list for the tray and for the window's own menu
function entries() {
  const check = (label, checked, click) => ({ label, type: "checkbox", checked, click: () => { click(); rebuild(); } });
  return [
    { label: say("Öffnen", "Open"), click: open },
    check(say("Mikrofon stumm", "Mute microphone"), muted, () => mute(!muted)),
    check(say("Nicht stören", "Do not disturb"), settings.dnd, () => change({ dnd: !settings.dnd })),
    { type: "separator" },
    ...(settings.origin ? [
      { label: say("Link öffnen", "Open a link"), click: () => { open(); show("link"); } },
      { label: say("Server wechseln", "Change server"), click: forget },
    ] : []),
    ...(gameMode ? [] : [check(say("Beim Schließen im Infobereich bleiben", "Keep in the tray when closed"), settings.tray, () => change({ tray: !settings.tray }))]),
    // a Flatpak may not write autostart entries
    ...(flatpak ? [] : [check(say("Beim Anmelden starten", "Start when you sign in"), existsSync(autostartFile()), () => setAutostart(!existsSync(autostartFile())))]),
    check(say("Stumm mit Strg+Alt+M", "Mute with Ctrl+Alt+M"), settings.shortcut, () => { change({ shortcut: !settings.shortcut }); shortcut(settings.shortcut); }),
    ...(update ? [{ label: say("Neue Version ", "New version ") + update, click: () => browser("https://github.com/B1progame/Obsydyn/releases") }] : []),
    { type: "separator" },
    { label: say("Beenden", "Quit"), click: () => { quitting = true; app.quit(); } },
  ];
}
const menu = () => Menu.buildFromTemplate(entries());
let inMenu = false;
function rebuild() { tray?.setContextMenu(menu()); }

async function connect({ origin, url }) {
  if (!sameServer(url, origin, dev)) throw "invalid";
  let info;
  try { info = await (await fetch(origin + "/api/server-info", { redirect: "error", signal: AbortSignal.timeout(12000) })).json(); }
  catch { throw "nothere"; }
  if (info?.product !== "obsydyn-online") throw "nothere";
  change({ origin });
  load(url);
}
const commands = {
  state: () => ({ origin: settings.origin, dev, page, lang: settings.lang }),
  connect,
  open_link: ({ url, mail: isMail }) => {
    if (!(isMail ? mailStep(url) : sameServer(url, settings.origin, dev))) throw "other";
    nav.mail(isMail);
    load(url);
  },
  retry: () => load(settings.origin),
  change_server: forget,
  menu: () => {
    inMenu = true;
    site?.setVisible(false);
    ui.webContents.focus();
    return entries().map((e, i) => (e.type === "separator" ? { id: "-" } : { id: String(i), text: e.label, check: e.type === "checkbox" ? e.checked : null }));
  },
  menu_do: ({ id }) => {
    inMenu = false;
    if (id !== "") entries()[Number(id)]?.click?.();
    site?.setVisible(page === "site" && !asking);
    if (page === "site") site?.webContents.focus();
  },
  answer_ask: ({ id, yes }) => {
    if (asking?.id !== id) return;
    if (yes === null) asking.shown(); else asking.done(yes === true);
  },
  window_do: ({ what }) => (what === "min" ? win.minimize() : what === "max" ? (win.isMaximized() ? win.unmaximize() : win.maximize()) : win.close()),
};
ipcMain.handle("shell", async (event, cmd, args) => {
  // the title bar and own pages only
  if (event.sender !== ui?.webContents || !Object.hasOwn(commands, cmd)) throw new Error("not allowed");
  try { return await commands[cmd](args ?? {}); }
  catch (e) { throw new Error(String(e)); }
});

async function lookForUpdate() {
  if (flatpak || dev) return; // Flatpak updates itself from its repository
  try {
    const list = await (await fetch("https://api.github.com/repos/B1progame/Obsydyn/releases?per_page=30", { headers: { "user-agent": "Obsydyn-updater" }, signal: AbortSignal.timeout(15000) })).json();
    for (const r of list) {
      const v = String(r.tag_name ?? "").replace(/^v/, "");
      if (r.draft || v.includes("nightly") || (r.prerelease && !app.getVersion().includes("-"))) continue;
      if (newer(v, update || app.getVersion()) && r.assets?.some((a) => a.name.startsWith("Obsydyn-Lite_"))) update = v;
    }
    if (update) { note(say("Eine neue Version ist da: ", "A new version is there: ") + update); rebuild(); }
  } catch { /* no network: look again next start */ }
}

// The shell's own question, in "ui"; the server's page is hidden while it stands. null: it did not come up.
let asking = null;
async function ask(q) {
  if (!ui) return null;
  const id = randomUUID();
  let done, shown;
  const answered = new Promise((r) => { done = r; });
  const there = new Promise((r) => { shown = r; setTimeout(() => r(false), 3000); });
  inMenu = false;
  asking = { id, done, shown: () => shown(true) };
  site?.setVisible(false);
  ui.webContents.focus();
  void ui.webContents.executeJavaScript(`window.ask && window.ask(${JSON.stringify({ ...q, id })})`).catch(() => {});
  let answer = null;
  if (await there) {
    const late = setTimeout(() => done(false), 60_000);
    answer = await answered;
    clearTimeout(late);
  }
  asking = null;
  void ui.webContents.executeJavaScript("window.askDone && window.askDone()").catch(() => {});
  site?.setVisible(page === "site");
  site?.webContents.focus();
  return answer;
}

/** What handoff.mjs needs: the saved server, who the page says is signed in, the question, and "connect". */
async function inPage(script, until) {
  const c = site?.webContents;
  if (!c || !sameServer(c.getURL(), settings.origin, dev)) return null;
  for (let i = 0; i < 50; i++) {
    const v = await c.executeJavaScript(script).catch(() => null);
    if (!until || (v !== null && v !== "")) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}
const handoff = {
  origin: () => settings.origin,
  async account() {
    await inPage("window.__lite?.askAccount?.()");
    const a = await inPage("window.__lite?.account?.() ?? null", true);
    return a?.id ? a : null;
  },
  // Linux does not tell a program who is at the other end of the socket in a way Node can read, so the
  // question says what is being asked and that the code must match
  async confirm(code, account) {
    const lines = [
      say("Konto: {0}", "Account: {0}").replace("{0}", account.name),
      say("Code: {0}. Er muss in dem Programm genauso dastehen.", "Code: {0}. It has to be the same as in that program.").replace("{0}", code),
      say("Erlaube es nur, wenn du das gerade selbst angefangen hast.", "Allow it only if you just started this yourself."),
    ];
    if (dev && process.env.OBSYDYN_LITE_ANSWER) {
      if (process.env.OBSYDYN_LITE_ASKED) writeFileSync(process.env.OBSYDYN_LITE_ASKED, lines.join("\n"));
      return process.env.OBSYDYN_LITE_ANSWER === "yes";
    }
    open();
    const title = say("Ein anderes Programm bei deinem Konto anmelden?", "Sign in another program to your account?");
    const no = say("Nicht erlauben", "Do not allow"), yes = say("Erlauben", "Allow");
    // inside Lite's own window, where a controller can answer it too
    const answer = await ask({ title, lines, no, yes });
    if (answer !== null) return answer;
    const { response } = await dialog.showMessageBox(win, { type: "question", noLink: true, title: NAME,
      message: title, detail: lines.join("\n\n"), buttons: [no, yes], defaultId: 0, cancelId: 0 });
    return response === 1;
  },
  async approve(code) {
    await inPage(`window.__lite?.approve?.(${JSON.stringify(code)})`);
    return (await inPage("window.__lite?.approved?.() || null", true)) === "ok";
  },
};

app.on("second-instance", open);
app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => { quitting = true; });

app.whenReady().then(async () => {
  if (!app.hasSingleInstanceLock()) return;
  speech = await import(pathToFileURL(join(web, "lang.mjs")).href);
  try { settings = { ...settings, ...JSON.parse(readFileSync(file(), "utf8")) }; } catch { /* first start */ }
  page = settings.origin ? "site" : "welcome";

  const server = session.fromPartition("persist:server");
  const ours = (url) => sameServer(url, settings.origin, dev);
  const allowed = (p) => ALLOWED.has(p) && !(dev && p === "notifications");
  server.setPermissionRequestHandler((_wc, permission, done, details) => done(allowed(permission) && ours(details.requestingUrl)));
  server.setPermissionCheckHandler((_wc, permission, origin) => allowed(permission) && ours(origin));
  // on Wayland this opens the system's own picker (PipeWire portal), on X11 we ask; sound of the computer is not offered on Linux
  const portal = process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY;
  server.setDisplayMediaRequestHandler((request, done) => {
    const answer = (video) => { try { done(video ? { video } : {}); } catch { /* Electron throws when nothing is given */ } };
    if (!ours(request.securityOrigin)) return answer(null);
    desktopCapturer.getSources({ types: ["screen", "window"] })
      .then((s) => shareSource(s, portal, pickSource)).then(answer, () => answer(null));
  });

  // the script of init.js, for the saved server's page only
  ipcMain.on("init", (event) => { event.returnValue = event.sender === site?.webContents && ours(event.senderFrame?.url ?? "") ? initScript() : ""; });

  win = new BaseWindow({ width: 1100, height: 760, minWidth: 480, minHeight: 420, frame: false, show: false, backgroundColor: DARK, title: NAME, icon: join(web, "logo.png"), ...(settings.bounds ?? {}) });
  ui = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: join(here, "preload.cjs") } });
  ui.setBackgroundColor(DARK);
  ui.webContents.on("will-navigate", (e) => e.preventDefault());
  ui.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.contentView.addChildView(ui);
  layout();
  if (settings.maximized) win.maximize();
  win.on("resize", layout);
  win.on("close", (event) => {
    change({ bounds: win.getNormalBounds(), maximized: win.isMaximized() });
    if (quitting || gameMode || !settings.tray) return;
    event.preventDefault();
    win.hide();
    if (!settings.trayTold) { note(say("Läuft im Infobereich weiter, damit Anrufe klingeln. Das kannst du im Menü abschalten.", "Keeps running in the tray so calls can ring. You can switch that off in the menu.")); change({ trayTold: true }); }
  });
  void ui.webContents.loadFile(join(web, "index.html")).then(() => { if (!dev && !process.argv.includes("--tray")) win.show(); });

  tray = new Tray(nativeImage.createFromPath(join(web, "logo.png")).resize({ width: 24, height: 24 }));
  tray.setToolTip(NAME);
  tray.on("click", open);
  rebuild();
  if (settings.shortcut) shortcut(true);
  if (settings.origin) load(settings.origin);
  // read from the page (it cannot call us): the unread number, and whether a call runs.
  // Do not disturb also keeps the page from ringing, but never silences a call one is in
  setInterval(async () => {
    const c = site?.webContents;
    if (!c) return showUnread(0);
    const [live, count, lang] = await c.executeJavaScript('[!!window.__lite?.live(), window.__lite?.unread?.() ?? 0, window.__lite?.lang?.() ?? ""]').catch(() => [false, 0, ""]);
    if (lang && lang !== settings.lang && speech.pick(lang, []) === lang) {
      change({ lang });
      rebuild();
      void ui.webContents.executeJavaScript(`window.speak && window.speak(${JSON.stringify(lang)})`).catch(() => {});
    }
    showUnread(Math.max(0, Math.min(999, count | 0)));
    c.setAudioMuted(settings.dnd && !live);
  }, 700);
  // a test run listens only where it is told to
  serve(dev ? process.env.OBSYDYN_LITE_PIPE : process.platform === "linux" ? socketPath() : "", handoff);
  void lookForUpdate();
});
