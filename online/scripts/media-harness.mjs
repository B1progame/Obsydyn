// The media parts on their own, in one headless Chrome against `vite` (web/harness-media.html):
// real photo/GIF preparation, real WebRTC between two in-page devices, and pictures of every part.
//   cd online/web && npx vite --port 8991      then   BASE=http://localhost:8991 node ../scripts/media-harness.mjs
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8991";
const OUT = fileURLToPath(new URL("../../review/online/shots10/", import.meta.url));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 180000, args: ["--mute-audio", "--no-first-run", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--disable-background-timer-throttling"] });

async function open(view, w = 390, h = 844, more = "") {
  const page = await browser.newPage();
  page.on("pageerror", (e) => fails.push("pageerror " + view + ": " + e.message));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warn") console.log("console", m.text().slice(0, 200)); });
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, ...(w < 700 ? { isMobile: true, hasTouch: true } : {}) });
  await page.goto(`${BASE}/harness-media.html?view=${view}${more}`, { waitUntil: "networkidle0", timeout: 120000 });
  await page.waitForFunction(() => window.harness);
  return page;
}
const shot = (page, name) => page.screenshot({ path: OUT + name + ".png" });
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const click = (page, sel, re) => page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r).test((e.getAttribute("aria-label") ?? "") + " " + e.textContent)); if (!el) throw new Error("no " + s + " " + r); el.click(); }, sel, re);

const page = await open("chat");
await page.evaluate(() => window.harness.clear());

// a photo with a noisy gradient, a GIF and a 30 MB file that says it is an MP4
const made = await page.evaluate(async () => {
  const picture = (w, h, hue) => new Promise((done) => {
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `hsl(${hue} 70% 55%)`); g.addColorStop(1, `hsl(${hue + 90} 60% 18%)`);
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "rgba(255,255,255,.8)"; x.beginPath(); x.arc(w * 0.7, h * 0.3, h * 0.12, 0, 7); x.fill();
    c.toBlob(done, "image/png");
  });
  const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 2, 0, 2, 0, 128, 0, 0, 255, 0, 0, 0, 0, 255, 33, 254, 3, 103, 112, 115, 0, 44, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 3, 68, 2, 5, 0, 59]);
  const a = await window.harness.add(await picture(4000, 3000, 215));
  const b = await window.harness.add(await picture(900, 1200, 140));
  const c = await window.harness.add(await picture(1200, 900, 20));
  const d = await window.harness.add(new Blob([gif], { type: "image/gif" }));
  return [a, b, c, d].map((i) => ({ id: i.id, kind: i.kind, mime: i.mime, w: i.w, h: i.h, size: i.size, preview: !!i.preview }));
});
check(made[0].w === 2560 && made[0].h === 1920 && made[0].mime === "image/webp", "a 4000x3000 photo is drawn anew at 2560 as WebP");
check(made[3].kind === "gif" && made[3].size < 43, "a GIF stays a GIF and loses its comment");
const svg = await page.evaluate(() => window.harness.add(new Blob(["<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"], { type: "image/png" })).then(() => "taken", (e) => e.code));
check(svg === "type", "an SVG that calls itself PNG is refused");

await page.evaluate(() => window.harness.offline(true));
await page.evaluate((id) => window.harness.fetch(id), made[0].id);
await sleep(600);
check((await page.evaluate((id) => window.harness.state(id).phase, made[0].id)) === "waiting", "offline sender: the picture waits");
await shot(page, "01-waiting-390");
await page.evaluate(() => { window.harness.offline(false); window.harness.retry(); });
for (const m of made) await page.evaluate((id) => window.harness.fetch(id), m.id);
await page.waitForFunction((ids) => ids.every((id) => window.harness.url(id)), { timeout: 60000 }, made.map((m) => m.id));
check(true, "four files arrive over real WebRTC connections");
await sleep(500);
check((await page.evaluate(() => window.harness.open())) === 0, "connections are closed when idle");
await shot(page, "02-chat-390");
check((await wide(page)) <= 0, "no sideways scrolling at 390");

await click(page, ".msg button", "Foto öffnen");
await sleep(500);
await shot(page, "03-viewer-390");
await page.keyboard.press("Escape");
await sleep(400);
check(!(await page.$(".viewer")), "Escape closes the viewer");

await page.$eval("#textmsg", (e) => e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
await sleep(400);
await shot(page, "04-menu-390");
const inside = await page.$eval(".menu", (m) => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
check(inside, "the message menu stays inside the screen");
await click(page, "[role=menuitem]", "Für alle löschen");
await sleep(400);
await shot(page, "05-undo-390");

await click(page, "button", "Anhängen");
await sleep(400);
await shot(page, "06-attach-390");
await click(page, "[role=menuitem]", "GIF");
await sleep(700);
await shot(page, "07-gifs-390");
await page.keyboard.press("Escape");
await sleep(400);
const input = await page.$('input[type=file][multiple][accept^="image/*"]');
const { writeFileSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const png = await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 800, height: 500 }); const x = c.getContext("2d"); x.fillStyle = "#4b3a9e"; x.fillRect(0, 0, 800, 500); x.fillStyle = "#5cd2e8"; x.fillRect(100, 100, 300, 250); return c.toDataURL().split(",")[1]; });
const tmp = tmpdir() + "/harness-photo.png";
writeFileSync(tmp, Buffer.from(png, "base64"));
await input.uploadFile(tmp, tmp);
await page.waitForSelector(".shots img");
await sleep(400);
await shot(page, "08-preview-390");
await page.keyboard.press("Escape");
await sleep(400);

await click(page, "button", "Texteffekte");
await sleep(700);
await shot(page, "09-effectpicker-390");
await page.keyboard.press("Escape");

// 30 MB, stopped in the middle and continued
const big = await page.evaluate(async () => {
  // a real, tiny recording is padded with a "free" box up to 30 MB, so the player accepts it
  const c = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });
  const x = c.getContext("2d");
  const rec = new MediaRecorder(c.captureStream(15), { mimeType: MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : "video/webm" });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.start(100);
  for (let i = 0; i < 24; i++) { x.fillStyle = `hsl(${i * 15} 60% 40%)`; x.fillRect(0, 0, 320, 240); x.fillStyle = "#fff"; x.fillRect(i * 12, 100, 30, 30); await new Promise((r) => setTimeout(r, 66)); }
  rec.stop();
  await stopped;
  const small = new Uint8Array(await new Blob(parts).arrayBuffer());
  const mp4 = rec.mimeType.includes("mp4");
  const pad = new Uint8Array(30 * 1024 * 1024);
  if (mp4) { new DataView(pad.buffer).setUint32(0, pad.length); pad.set([102, 114, 101, 101], 4); }
  const t0 = performance.now();
  const item = await window.harness.add(new Blob([small, pad], { type: rec.mimeType }));
  return { id: item.id, size: item.size, mime: item.mime, dur: item.dur, sealMs: Math.round(performance.now() - t0) };
});
console.log("video", JSON.stringify(big));
const t0 = Date.now();
await page.evaluate((id) => window.harness.fetch(id), big.id);
await page.waitForFunction((id) => window.harness.state(id)?.got > 3_000_000, { polling: 5 }, big.id);
await page.evaluate((id) => window.harness.pause(id), big.id);
await sleep(300);
const have = await page.evaluate((id) => window.harness.have(id), big.id);
check(have >= 2 && have < 31 && (await page.evaluate((id) => window.harness.state(id).phase, big.id)) === "paused", "30 MB: paused with " + have + " segments kept");
await page.evaluate((id) => window.harness.fetch(id), big.id);
await page.waitForFunction((id) => window.harness.url(id), { timeout: 90000 }, big.id);
check((await page.evaluate((id) => window.harness.check(id), big.id)) === big.size, "30 MB: continued, complete and hash checked in " + (Date.now() - t0) + " ms");
await page.close();

const small = await open("chat", 320, 640);
await small.evaluate(() => window.harness.clear());
await click(small, "button", "Anhängen");
await sleep(400);
await shot(small, "10-attach-320");
check((await wide(small)) <= 0, "no sideways scrolling at 320");
await click(small, "button", "Texteffekte");
await sleep(600);
await shot(small, "11-effectpicker-320");
await small.close();

const st = await open("stickers", 390, 844);
await sleep(7000);
await shot(st, "12-stickers");
await st.close();
const fx = await open("effects", 390, 844);
await sleep(500);
await shot(fx, "13-effects-moving");
await sleep(6000);
await shot(fx, "14-effects-rest");
for (const s of ["Kristall", "Lichtstrahl", "Echo", "Sterne"]) {
  await click(fx, "button", s);
  await sleep(900);
  await shot(fx, "15-screen-" + s.toLowerCase());
  await sleep(2500);
}
check(!(await fx.$(".fxscreen")), "screen effects remove themselves");
await fx.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
await fx.reload({ waitUntil: "networkidle0" });
await sleep(500);
check((await fx.$$(".ch.play")).length === 0 && (await fx.$$("button.again")).length > 0, "less motion: text stands still with a play button");
await fx.close();
const desk = await open("chat", 1280, 800);
await click(desk, "button", "Anhängen");
await click(desk, "[role=menuitem]", "Kamera");
const lit = () => desk.waitForSelector(".shutter:not([disabled])", { timeout: 20000 }).then(() => true, () => false);
check(await lit(), "the webcam opens on a computer");
await sleep(800);
await shot(desk, "16-camera-desktop");
await desk.click(".shutter");
check(await desk.waitForSelector(".shots img", { timeout: 20000 }).then(() => true, () => false), "a taken photo goes to the preview");
await desk.keyboard.press("Escape");
await sleep(400);
await click(desk, "button", "Anhängen");
await click(desk, "[role=menuitem]", "Kamera");
await lit();
await click(desk, ".modes button", "Video");
await sleep(600);
await lit();
await desk.click(".shutter");
await sleep(2000);
await desk.click(".shutter");
const recorded = await desk.waitForSelector(".shots video", { timeout: 30000 }).then(() => true, () => false);
check(recorded, "a recorded video goes to the preview");
if (recorded) await shot(desk, "18-recorded-desktop");
await desk.close();
const store = await open("storage", 320, 640, "&lang=en");
await sleep(400);
await shot(store, "17-storage-320-en");
await store.close();

await browser.close();
console.log(fails.length ? "FAILED " + fails.length + "\n" + fails.join("\n") : "all passed");
process.exit(fails.length ? 1 : 0);
