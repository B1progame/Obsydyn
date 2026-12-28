// Sign-in with another device in real browsers: a phone web app shows a code, a signed-in PC confirms it.
// Fresh server state, BASE=…
import puppeteer from "puppeteer-core";
import qrcode from "../web/node_modules/qrcode-generator/dist/qrcode.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// the camera of this browser films a file: a picture of a QR code, written just before the camera opens
const CAMERA = join(tmpdir(), "obsydyn-code-check.y4m");
function film(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), W = 640, H = 480, cell = Math.floor(360 / (n + 8)), size = cell * n;
  const y = Buffer.alloc(W * H, 110);
  for (let j = -4 * cell; j < size + 4 * cell; j++) for (let i = -4 * cell; i < size + 4 * cell; i++) {
    const dark = i >= 0 && j >= 0 && i < size && j < size && q.isDark(Math.floor(j / cell), Math.floor(i / cell));
    y[(j + ((H - size) >> 1)) * W + i + ((W - size) >> 1)] = dark ? 20 : 240;
  }
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, Buffer.alloc(W * H / 2, 128)]);
  writeFileSync(CAMERA, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F15:1 Ip A1:1 C420jpeg\n`), ...Array(5).fill(frame)]));
}
film("https://nothing.example/");
const SHOTS = process.env.SHOTS ?? fileURLToPath(new URL("../../review/online/shots7/", import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const wasm = (await WebAssembly.instantiate(readFileSync(new URL("../web/src/lib/qr/reader.wasm", import.meta.url)))).instance.exports;
/** what a camera would read in a screenshot of this element */
async function readQr(page, selector) {
  const png = await (await page.$(selector)).screenshot({ encoding: "base64" });
  const { w, h, grey } = await page.evaluate(async (png) => {
    const img = new Image(); img.src = "data:image/png;base64," + png; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width + 40; c.height = img.height + 40;
    const x = c.getContext("2d"); x.fillStyle = "#777"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 20, 20);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    return { w: c.width, h: c.height, grey: Array.from({ length: c.width * c.height }, (_, i) => (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8) };
  }, png);
  const at = wasm.room(w, h);
  new Uint8Array(wasm.memory.buffer, at, w * h).set(grey);
  const n = wasm.read(w, h);
  return new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, at, n).slice());
}

const BASE = process.env.BASE ?? "http://localhost:8795";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--no-first-run", "--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + CAMERA] });
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", what); };
const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };
const text = (p) => p.evaluate(() => document.body.innerText);
const press = async (p, re) => {
  if (!(await until(() => p.evaluate((r) => { const e = [...document.querySelectorAll("button, a")].find((x) => !x.disabled && new RegExp(r, "i").test(x.textContent)); e?.click(); return !!e; }, re)))) throw new Error("no button " + re);
};
async function open(w, h, app) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: w, height: h });
  await page.evaluateOnNewDocument((app) => {
    localStorage.setItem("lang", "de");
    if (!app) return;
    Object.defineProperty(navigator, "standalone", { value: true });
    Object.defineProperty(navigator, "platform", { value: "iPhone" });
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148" });
  }, app);
  page.on("pageerror", (e) => check(false, "page error: " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return page;
}
const shot = (p, n) => p.screenshot({ path: join(SHOTS, `code-${n}.png`) });

try {
  const pc = await open(1280, 800);
  await pc.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await pc.type("#u", "alice"); await pc.click(".auth-card button.primary");
  await pc.waitForSelector("#i"); await pc.type("#i", "dev-bootstrap-invite"); await pc.click(".auth-card button.primary");
  await pc.waitForSelector(".auth-who"); await pc.click(".auth-card button.primary");
  await pc.waitForSelector(".dock", { timeout: 15000 });
  await pc.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => pc.keyboard.press("Escape")).catch(() => {});

  const phone = await open(390, 844, true);
  await phone.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await shot(phone, "start");
  await press(phone, "Mit anderem Gerät");
  const code = await phone.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  const number = await phone.$eval(".code-in b", (e) => e.textContent);
  check(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), "the phone shows a code");
  check(await phone.evaluate((c) => document.querySelector(".code-in a").getAttribute("href") === "x-safari-" + location.origin + "/#/link/" + c, code), "and a way into Safari with the code in it");
  check(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is wider than the phone");
  await shot(phone, "code");

  // a person who is not signed in there yet comes back to the code after the sign-in
  await pc.bringToFront();
  await pc.evaluate(() => fetch("/api/auth/logout", { method: "POST" }));
  await pc.goto(BASE + "/#/link/" + code, { waitUntil: "networkidle0" }); await pc.reload({ waitUntil: "networkidle0" });
  await press(pc, "Mit Passkey");
  check(await until(async () => (await text(pc)).includes(number)), "after the sign-in the PC shows the same check number");
  await shot(pc, "confirm");
  check(!(await phone.$(".dock")), "nothing happens before the yes");
  await press(pc, "^\\s*Verbinden");
  await phone.bringToFront();
  check(await until(async () => !!(await phone.$(".dock"))), "the phone goes on by itself");
  check(!(await text(phone)).includes("Bestätige"), "and needs no second approval");
  await phone.reload({ waitUntil: "networkidle0" });
  check(!!(await phone.waitForSelector(".dock", { timeout: 8000 }).catch(() => null)), "it stays signed in after a reload");

  const other = await open(390, 844, true);
  await other.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await press(other, "Mit anderem Gerät");
  const second = await other.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  await pc.goto(BASE + "/#/link/" + second, { waitUntil: "networkidle0" }); await pc.reload({ waitUntil: "networkidle0" });
  await pc.bringToFront();
  await press(pc, "Ablehnen");
  await other.bringToFront();
  check(await until(async () => /wurde abgelehnt/.test(await text(other))) && !(await other.$(".dock")), "a no keeps the other phone out and says so");

  // a PC's browser shows the QR code behind "Sign in with another device"
  const desk = await open(1100, 760);
  await desk.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  check(!(await desk.$(".qr-card")), "browser: no code until asked");
  await press(desk, "Mit anderem Gerät");
  await desk.waitForSelector(".qr-card svg");
  const shown = await desk.$eval(".code-in .bignumber", (x) => x.textContent);
  check((await readQr(desk, ".qr-card")) === BASE + "/#/link/" + shown, "browser: the QR code (gem in the middle) reads as the link");
  await shot(desk, "desktop");

  // Obsydyn Lite: the code is there at once; Google refuses its sign-in in an app window, so the browser does it
  const lite = await open(1100, 716);
  await lite.evaluateOnNewDocument(() => { window.__lite = {}; });
  await lite.setRequestInterception(true);
  lite.on("request", (r) => r.url().endsWith("/api/auth/providers")
    ? r.respond({ contentType: "application/json", body: JSON.stringify({ firebase: { apiKey: "x", authDomain: "x.example", projectId: "x", appId: "x", providers: ["google", "email"] }, discord: false }) })
    : r.continue());
  await lite.goto(BASE + "/", { waitUntil: "networkidle0" });
  await lite.waitForSelector(".qr-card svg");
  check(await lite.evaluate(() => document.documentElement.classList.contains("lite")), "Lite: a signed-out Lite shows the code by itself");
  const third = await lite.$eval(".code-in .bignumber", (x) => x.textContent);
  const way = BASE + "/#/link/" + third;
  check((await readQr(lite, ".qr-card")) === way, "Lite: the QR code reads as the link");
  check((await lite.$$(".provider.google")).length === 1 && !(await lite.$(".mail-row")), "Lite: one Google button, no form that cannot come back");
  check(await lite.evaluate((w) => [...document.querySelectorAll(".code-in a")].length === 2 && [...document.querySelectorAll(".code-in a")].every((a) => a.href === w && a.target === "_blank"), way), "Lite: the browser and Google buttons open the link outside");
  await shot(lite, "lite");
  for (const [w, h] of [[480, 376], [1920, 1036]]) {
    await lite.setViewport({ width: w, height: h });
    await sleep(300);
    check(await lite.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Lite: nothing is wider than ${w} px`);
    await lite.$eval(".code-in", (e) => e.scrollIntoView({ block: "center" }));
    await shot(lite, `lite-${w}`);
  }
  for (const scale of [1.25, 1.5]) {
    await lite.setViewport({ width: Math.round(1100 / scale), height: Math.round(716 / scale), deviceScaleFactor: scale });
    await sleep(300);
    await lite.$eval(".code-in", (e) => e.scrollIntoView({ block: "center" }));
    await shot(lite, `lite-scale${scale * 100}`);
    check((await readQr(lite, ".qr-card")) === way, `Lite: the code reads at ${scale * 100} %`);
  }
  await lite.setViewport({ width: 1100, height: 716 });

  // the signed-in phone: Me, Devices and sign-in, "Sign in on a PC"
  const scanner = await open(390, 844);
  await scanner.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await press(scanner, "Mit anderem Gerät");
  const mine = await scanner.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  await pc.bringToFront();
  await pc.goto(BASE + "/#/link/" + mine, { waitUntil: "networkidle0" }); await pc.reload({ waitUntil: "networkidle0" });
  await press(pc, "^\\s*Verbinden");
  await scanner.bringToFront();
  check(await until(async () => !!(await scanner.$(".dock"))), "the scanning phone is signed in");
  await scanner.evaluate(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__asked = [];
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await ask(c); window.__asked.push({ audio: !!c.audio, tracks: s.getTracks() }); return s; };
  });
  const released = () => scanner.evaluate(() => window.__asked.every((a) => !a.audio && a.tracks.every((t) => t.readyState === "ended")));
  await scanner.evaluate(() => { location.hash = "#/settings/devices"; });
  await sleep(500);
  await shot(scanner, "devices");
  await scanner.setViewport({ width: 360, height: 640 });
  check(await scanner.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is wider than a 360 px phone");
  for (const [bad, what] of [["https://evil.example/#/link/" + third, "another server's link"], [BASE + "/#/party/ABCDEFGH", "a link that is not a sign-in"]]) {
    film(bad);
    await press(scanner, "Am PC anmelden");
    check(await until(async () => /Das ist kein Anmeldecode/.test(await text(scanner))), `the scanner refuses ${what}`);
    check(await scanner.evaluate(() => location.hash === "#/link/scan") && !(await text(scanner)).includes("evil.example"), "and neither opens nor shows it");
    if (bad.includes("evil")) await shot(scanner, "scan-refused");
    await press(scanner, "^\\s*Zurück");
    check(await until(async () => !(await scanner.$(".scan"))) && (await released()), "Back lets the camera go; no microphone was asked for");
  }
  film(way);
  await press(scanner, "Am PC anmelden");
  check(await until(async () => /Obsydyn Lite · /.test(await text(scanner))), "the scanned code leads to the question, with the device named");
  check(await scanner.evaluate((c) => location.hash === "#/link/" + c, third), "with the code of the Lite window");
  check((await released()), "the camera is let go at once");
  check(!(await lite.$(".dock")), "nothing is signed in before the tap");
  await shot(scanner, "scan-confirm");
  await press(scanner, "^\\s*Verbinden");
  await lite.bringToFront();
  check(await until(async () => !!(await lite.$(".dock"))), "Lite: is signed in by itself after the yes on the phone");
  check(await lite.evaluate(() => !document.querySelector(".top-brand") || getComputedStyle(document.querySelector(".top-brand")).display === "none"), "Lite: the website's brand row is gone");
  await shot(lite, "lite-in");
} catch (e) { check(false, e.message); }
await browser.close();
console.log(failed ? "FAILED " + failed : "ALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
