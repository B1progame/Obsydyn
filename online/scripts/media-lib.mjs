// Shared by the media-check-*.mjs scripts: people in their own headless Chrome contexts against a LOCAL server
// with a fresh database, and the things they do in a chat.   BASE=http://localhost:8992 node media-check-1.mjs
import puppeteer from "puppeteer-core";

export const BASE = process.env.BASE ?? "http://localhost:8787";
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log("only against this computer"); process.exit(2); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
export const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
export const until = async (fn, ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(300); } return false; };
export const slow = { timeout: 120000 };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 240000, args: ["--mute-audio", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

export async function user(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  await page.setViewport({ width: 1100, height: 800 });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem("lang", "en"); } catch { /* about:blank */ } });
  page.on("pageerror", (e) => fails.push(name + " pageerror: " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, ctx, name };
}
export const click = (u, sel, re) => u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.getAttribute("aria-label") ?? "") + " " + e.textContent)); if (!el) throw new Error("no " + s + " " + r); el.click(); }, sel, re);
export const api = (u, m, p, b) => u.page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), m, p, b);

async function register(u, username, invite) {
  await u.page.goto(BASE + "/", { waitUntil: "networkidle0", ...slow });
  await click(u, "a", "Create account"); await u.page.waitForSelector("#u");
  await u.page.type("#u", username); await u.page.type("#d", username);
  await u.page.click(".auth-card button.primary"); await u.page.waitForSelector("#i");
  await u.page.type("#i", invite); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".auth-who"); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".dock");
  const note = await u.page.waitForSelector(".sheet-wrap button.primary", { timeout: 6000 }).catch(() => null);
  if (note) { await note.evaluate((b) => b.click()); await sleep(600); }
  u.id = (await api(u, "GET", "/api/me")).user.id;
  u.username = username;
}

/** the first name is the owner; everybody is a friend of the owner */
export async function people(...names) {
  const out = [];
  for (const [i, name] of names.entries()) {
    const u = await user(name);
    const code = i ? (await api(out[0], "POST", "/api/admin/invites", { note: name, approve: false })).code : "dev-bootstrap-invite";
    await register(u, name, code);
    out.push(u);
    if (i) {
      await api(out[0], "POST", "/api/friends/request", { username: name });
      await api(u, "POST", "/api/friends/respond", { userId: out[0].id, accept: true });
    }
  }
  return out;
}

export async function openChat(u, conv) {
  await u.page.goto(BASE + "/#/chats/" + conv, slow);
  await u.page.reload({ waitUntil: "networkidle0", ...slow });
  await u.page.waitForSelector(".composer textarea");
  await sleep(1200);
}
export const away = (u) => u.page.goto("about:blank");
export const say = async (u, text) => { await u.page.type(".composer textarea", text); await sleep(150); await u.page.$eval(".composer .send", (b) => b.click()); };

/** picks made-up files as if from the phone, and sends them */
export async function attach(u, kinds, caption = "") {
  await u.page.evaluate(async (kinds) => {
    const picture = (hue) => new Promise((done) => {
      const c = Object.assign(document.createElement("canvas"), { width: 1600, height: 1200 });
      const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 1600, 1200);
      g.addColorStop(0, `hsl(${hue} 70% 55%)`); g.addColorStop(1, `hsl(${hue + 90} 60% 18%)`);
      x.fillStyle = g; x.fillRect(0, 0, 1600, 1200);
      c.toBlob((b) => done(new File([b], "IMG_1.png", { type: "image/png" })), "image/png");
    });
    const gif = () => new File([new Uint8Array([71, 73, 70, 56, 57, 97, 2, 0, 2, 0, 128, 0, 0, 255, 0, 0, 0, 0, 255, 44, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 3, 68, 2, 5, 0, 59])], "a.gif", { type: "image/gif" });
    const video = async () => {
      const c = Object.assign(document.createElement("canvas"), { width: 320, height: 240 }), x = c.getContext("2d");
      const rec = new MediaRecorder(c.captureStream(15), { mimeType: "video/mp4" });
      const parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start(100);
      for (let i = 0; i < 20; i++) { x.fillStyle = `hsl(${i * 18} 60% 40%)`; x.fillRect(0, 0, 320, 240); await new Promise((r) => setTimeout(r, 70)); }
      rec.stop(); await stopped;
      const pad = new Uint8Array(30 * 1024 * 1024);
      new DataView(pad.buffer).setUint32(0, pad.length); pad.set([102, 114, 101, 101], 4);
      return new File([...parts, pad], "v.mp4", { type: "video/mp4" });
    };
    const dt = new DataTransfer();
    let hue = 200;
    for (const k of kinds) dt.items.add(k === "gif" ? gif() : k === "video" ? await video() : await picture((hue += 70)));
    const input = document.querySelector('.composer input[type="file"][multiple]');
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, kinds);
  await u.page.waitForSelector("dialog button.go:not([disabled])", { timeout: 90000 });
  if (caption) await u.page.type("dialog input", caption);
  await u.page.$eval("dialog button.go", (b) => b.click());
}

/** how many pictures and videos in the open chat are really here (have an address) */
export const loaded = (u, sel = ".messages .media img, .messages .media video") => u.page.$$eval(sel, (e) => e.length);
export const messagesText = (u) => u.page.$eval(".messages", (e) => e.innerText);
/** files kept on this device */
export const kept = (u) => u.page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open("obsydyn-media", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => { const q = r.result.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => res(q.result.filter((k) => String(k).startsWith("f:")).length); };
}));

/** opens the menu of the last message that matches, and picks an entry */
export async function menu(u, sel, entry) {
  await u.page.evaluate((s) => { const all = [...document.querySelectorAll(s)]; const el = all.at(-1).closest(".content"); el.firstElementChild.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button: 2 })); el.firstElementChild.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })); }, sel);
  await u.page.waitForSelector("[role=menu] [role^=menuitem]");
  await sleep(250);
  await click(u, "[role^=menuitem]", entry);
}

export async function done() {
  await browser.close();
  console.log(fails.length ? "\nFAILED:\n" + fails.join("\n") : "\nall good");
  process.exit(fails.length ? 1 : 0);
}
