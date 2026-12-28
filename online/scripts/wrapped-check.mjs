// Wrapped on the website, with a fresh local server on BASE. `node wrapped-check.mjs demo` goes through every card at
// four sizes; `node wrapped-check.mjs sealed` lets a test device (crates/obsydyn-online, tests/pc.rs) publish a sealed
// record and reads it. SHOTS=folder takes pictures.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:9060";
const SHOTS = process.env.SHOTS;
const MODE = process.argv[2] ?? "demo";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(250); } return false; };
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const errors = [];
const SIZES = [[390, 844, true], [320, 640, true], [844, 390, true], [1280, 800, false]];

async function fresh([w, h, touch] = SIZES[0], lang = "de") {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, isMobile: touch, hasTouch: touch });
  await page.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), lang);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 401/.test(m.text())) errors.push(m.text()); });
  return page;
}
const kind = (page) => page.evaluate(() => document.querySelector("dialog.story .wcard")?.className.match(/k-(\w+)/)?.[1] ?? "");
/** Everything of the card is on the screen, nothing is cut, and the controls are big enough. */
const layout = (page) => page.evaluate(() => {
  const bad = [];
  const body = document.querySelector("dialog.story .body").getBoundingClientRect();
  const card = document.querySelector("dialog.story .wcard");
  if (card.scrollHeight > card.clientHeight + 2 || card.scrollWidth > card.clientWidth + 2) bad.push(`card overflows ${card.scrollHeight}/${card.clientHeight} ${card.scrollWidth}/${card.clientWidth}`);
  for (const e of card.querySelectorAll("*")) {
    const r = e.getBoundingClientRect();
    if (!r.width || e.closest(".sr") || e.classList.contains("sr")) continue;
    if (r.left < body.left - 2 || r.right > body.right + 2 || r.top < body.top - 2 || r.bottom > body.bottom + 2) { bad.push("outside: " + e.tagName + "." + e.className); break; }
  }
  for (const b of document.querySelectorAll("dialog.story button:not(.side)")) { const r = b.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) bad.push("small button " + b.textContent.trim()); }
  return bad;
});
/** Taps through the whole story; returns the cards seen. */
async function walk(page, label, shot) {
  const seen = [];
  const box = await (await page.$("dialog.story .wstage")).boundingBox();
  for (let i = 0; i < 14; i++) {
    await sleep(1000);
    const k = await kind(page);
    seen.push(k);
    const bad = await layout(page);
    if (bad.length) check(false, `${label} ${k}: ${bad.join(", ")}`);
    if (shot && SHOTS) await page.screenshot({ path: `${SHOTS}/${shot}-${String(i + 1).padStart(2, "0")}-${k}.png` });
    if (k === "close") break;
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.5);
  }
  return seen;
}
const ALL = "intro hours top list months rhythm longest trophies compare close";

async function demo() {
  const only = process.argv[3] ? Number(process.argv[3]) : -1;
  for (const [n, size] of SIZES.entries()) {
    if (only >= 0 && n !== only) continue;
    const [w, h] = size;
    const page = await fresh(size);
    await page.goto(BASE + "/?demo#/wrapped", { waitUntil: "networkidle0" });
    check(await until(() => page.$("dialog.story")), `${w}x${h}: the story opens`);
    const seen = await walk(page, `${w}x${h}`, `${w}x${h}`);
    check(seen.join(" ") === ALL, `${w}x${h}: all cards (${seen.join(" ")})`);
    await page.context?.();
  }
  if (only > 0) return;
  const page = await fresh();
  await page.goto(BASE + "/?demo#/games", { waitUntil: "networkidle0" });
  check(!!(await page.$('a[href="#/wrapped"]')), "Play links to it");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/page-games.png` });
  const go = (h) => page.evaluate((x) => (location.hash = x), h).then(() => sleep(700));
  await go("#/home");
  const month = new Date().getMonth();
  check(!!(await page.$('a[href="#/wrapped"]')) === (month === 11 || month === 0), "Start has its card in December and January only");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/page-home.png` });
  await go("#/pc");
  check(!!(await until(() => page.$(".mypc"))) && !(await page.$('a[href="#/wrapped"]')), "My PC is about the PC only");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/page-mypc.png` });
  await go("#/games");
  await page.click('a[href="#/wrapped"]');
  await until(() => page.$("dialog.story"));
  await sleep(700);
  const stage = await (await page.$("dialog.story .wstage")).boundingBox();
  const mid = [stage.width / 2, stage.height / 2];
  await page.keyboard.press("ArrowRight"); await sleep(200);
  check((await kind(page)) === "hours", "arrow right goes on");
  await page.keyboard.press("ArrowLeft"); await sleep(200);
  check((await kind(page)) === "intro", "arrow left goes back");
  await page.mouse.move(...mid); await page.mouse.down(); await sleep(8500);
  check((await kind(page)) === "intro", "holding pauses");
  await page.mouse.up(); await sleep(300);
  check((await kind(page)) === "intro", "releasing a hold does not turn the card");
  check(await until(async () => (await kind(page)) === "hours", 9000), "and it moves on by itself");
  await page.mouse.click(stage.width * 0.1, mid[1]); await sleep(300);
  check((await kind(page)) === "intro", "a tap on the left goes back");
  await page.click("dialog.story .years button:nth-of-type(2)"); await sleep(400);
  check(/20\d\d/.test(await page.$eval("dialog.story .giant", (e) => e.textContent)) && (await page.$eval("dialog.story .years button.on", (e) => e.textContent)) === String(new Date().getFullYear() - 1), "another year can be chosen");
  await page.keyboard.press("Escape"); await sleep(500);
  check(!(await page.$("dialog.story")) && /#\/games$/.test(page.url()), "Escape closes, back where it came from");
  await go("#/wrapped");
  await until(() => page.$("dialog.story")); await sleep(500);
  await page.mouse.move(mid[0], 200); await page.mouse.down(); await page.mouse.move(mid[0], 260, { steps: 3 }); await page.mouse.move(mid[0], 420, { steps: 5 }); await page.mouse.up(); await sleep(500);
  check(!(await page.$("dialog.story")), "a pull downwards closes");
  await go("#/wrapped"); await until(() => page.$("dialog.story"));
  await page.click("dialog.story header button"); await sleep(400);
  check(!(await page.$("dialog.story")), "the X closes");
  await go("#/home"); await go("#/wrapped"); await until(() => page.$("dialog.story")); await sleep(500);
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await sleep(600);
  await page.evaluate(() => { navigator.canShare = () => false; const draw = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { window.__png = this.toDataURL(); return draw.apply(this, a); }; HTMLAnchorElement.prototype.click = function () { window.__saved = { name: this.download, url: this.href }; }; });
  await page.click("dialog.story .wact .primary");
  check(!!(await until(() => page.evaluate(() => window.__saved?.name))), "share saves a picture where the phone cannot share");
  if (SHOTS) {
    const data = await page.evaluate(() => window.__png ?? "");
    if (data) (await import("node:fs")).writeFileSync(`${SHOTS}/share-picture.png`, Buffer.from(data.split(",")[1], "base64"));
  }
  // calm: nothing moves by itself
  const still = await fresh();
  await still.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await still.goto(BASE + "/?demo#/wrapped", { waitUntil: "networkidle0" });
  await until(() => still.$("dialog.story")); await sleep(8000);
  check((await kind(still)) === "intro", "reduced motion: no card turns by itself");
  // the child's story in Family
  const fam = await fresh();
  await fam.goto(BASE + "/?demo#/family", { waitUntil: "networkidle0" });
  await sleep(800);
  await fam.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Wrapped")?.click());
  await sleep(600);
  if (SHOTS) await fam.screenshot({ path: `${SHOTS}/page-family.png` });
  await fam.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Als Story/.test(b.textContent))?.click());
  check(!!(await until(() => fam.$("dialog.story"))), "Family: the child's story opens");
  const seen = await walk(fam, "child", "child");
  check(seen.join(" ") === "intro hours top list rhythm longest trophies close", `Family: only the cards with data (${seen.join(" ")})`);
  await fam.click("dialog.story header button"); await sleep(400);
  check(await fam.evaluate(() => !!document.querySelector(".wrapped .huge")), "the figures stay below");
}

async function sealed() {
  const page = await fresh(SIZES[0]);
  page.on("dialog", (d) => d.accept());
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await page.waitForSelector("#u"); await page.type("#u", "player"); await page.type("#d", "Player");
  await page.click(".auth-card button.primary");
  await page.waitForSelector("#i"); await page.type("#i", "dev-bootstrap-invite");
  await page.click(".auth-card button.primary");
  await page.waitForSelector(".auth-who"); await page.click(".auth-card button.primary");
  await page.waitForSelector(".dock", { timeout: 15000 });
  await page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => page.keyboard.press("Escape")).catch(() => {});
  const go = (h) => page.evaluate((x) => (location.hash = x), h).then(() => sleep(700));
  const says = (re) => until(async () => re.test(await page.evaluate(() => document.body.innerText)));
  await go("#/wrapped");
  check(await says(/Noch kein PC verbunden/), "empty: no PC linked");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/empty-nopc.png` });
  let out = "";
  const pc = spawn("cargo", ["test", "--quiet", "--test", "pc", "--", "--ignored", "--nocapture"], { cwd: new URL("../../crates/obsydyn-online", import.meta.url), env: { ...process.env, CARGO_BUILD_JOBS: "4", OBSYDYN_E2E_URL: BASE } });
  pc.stdout.on("data", (d) => (out += d)); pc.stderr.on("data", (d) => (out += d));
  try {
    await until(() => /^CODE \S+/m.test(out), 180000);
    await go("#/link/" + /^CODE (\S+)/m.exec(out)?.[1]);
    await until(() => page.$(".pair button.primary")); await page.click(".pair button.primary");
    check(!!(await until(() => /^TROPHIES/m.test(out), 40000)), "the test device links and publishes");
    await go("#/home"); await go("#/wrapped");
    check(!!(await until(() => page.$("dialog.story"))), "the story opens from the sealed record");
    const seen = await walk(page, "sealed", "sealed");
    check(seen.join(" ") === "intro hours top list months rhythm longest trophies close", `its cards (${seen.join(" ")})`);
    const raw = await page.evaluate(async () => await (await fetch("/api/pc")).text());
    check(!/Sealed Star|Farewell|wrapped|360000/.test(raw) && /blob/.test(raw), "the server holds nothing readable");
  } catch (e) { check(false, e.message); console.log(out.slice(-1500)); }
  pc.kill();
}

try { await (MODE === "sealed" ? sealed() : demo()); } catch (e) { check(false, e.stack); }
check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
