// The connecting picture, state by state, on a phone, with a pretend PC (no app, nothing is started).
// Fresh local server state, BASE=http://localhost:….
import { BASE, sleep, until, signedIn, fakePc } from "./pclink-common.mjs";

let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const { browser, page } = await signedIn();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let looks = 0;
page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/me") looks++; });
const go = (hash) => page.evaluate((h) => (location.hash = h), hash);
const state = () => page.evaluate(() => document.querySelector(".pcl")?.dataset.state ?? "");
// the state, and really on the screen: a clash with a class of the site once hid it
const is = (s, ms) => until(async () => (await state()) === s && (await page.$eval(".pcl", (x) => x.offsetWidth > 200 && x.offsetHeight > 100)), ms);
const says = () => page.evaluate(() => document.querySelector(".pcl [role=status]")?.textContent ?? "");
const ask = async (pc) => { await go("#/link/" + pc.code); return is("asking"); };
const tap = (sel) => page.click(sel);

// what reaches the server can be held back or cut, to see loading, errors and time-outs
let pcMode = "";
await page.setRequestInterception(true);
page.on("request", (r) => {
  if (new URL(r.url()).pathname !== "/api/pc" || !pcMode) return void r.continue();
  if (pcMode === "cut") return void r.abort();
  setTimeout(() => r.continue().catch(() => {}), 14000);
});

try {
  await go("#/pc");
  await sleep(1200);
  check(!(await page.$(".pcl")) && !!(await page.$(".pc-lonely")), "no PC yet: no picture, the page explains");

  const no = await fakePc();
  check(await ask(no) && /dein Ja/.test(await says()), "a code leads to: found, waiting for the yes");
  await tap(".pair .btn:not(.primary)");
  check(await is("refused") && /Abgelehnt/.test(await says()), "refused: said so");

  const left = await fakePc("Laptop");
  await ask(left);
  await tap(".pair button.primary");
  check(await is("waiting"), "after the yes: waiting for the PC, nothing claimed yet");
  await sleep(2500);
  check(!(await page.evaluate(() => /Verbunden\. Das andere/.test(document.body.innerText))), "and not called connected before it is");
  await go("#/home");
  await sleep(500);
  const before = looks;
  await sleep(4500);
  check(looks === before, "leaving in the middle stops the asking");

  const pc = await fakePc();
  await ask(pc);
  await tap(".pair button.primary");
  await is("waiting");
  await pc.connect();
  check(await is("joined") && /Versiegelte Verbindung/.test(await says()), "the PC connects: sealed connection made");
  check(!!(await page.$('.panel a[href="#/pc"]')), "with the way to My PC");

  await pc.share(page);
  await page.evaluate(() => sessionStorage.removeItem("pclink"));
  await go("#/pc");
  const t0 = Date.now();
  check(await is("joined", 4000) && (await page.$eval(".pcl", (e) => e.style.getPropertyValue("--ms"))) === "900ms", "My PC: the full success part the first time");
  check(await until(async () => !(await page.$(".pcl")), 3000) && Date.now() - t0 < 2500, "and it is gone by itself");
  check(!!(await page.$(".pc-monitor")) && !!(await page.$(".pc-games")), "leaving the real PC card");
  await go("#/home"); await sleep(300); await go("#/pc");
  check(await is("joined", 4000) && (await page.$eval(".pcl", (e) => e.style.getPropertyValue("--ms"))) === "400ms", "the next time it is the short one");
  await page.setViewport({ width: 1280, height: 800 });
  await go("#/home"); await sleep(800); await go("#/pc");
  check(await is("joined", 4000), "wide layout: shown too");
  await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true });
  await go("#/home"); await sleep(800); await go("#/pc");
  check(await is("joined", 4000), "phone on its side: shown too");
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await go("#/home"); await sleep(100); await go("#/pc"); await sleep(60); await go("#/home");
  await sleep(900);
  check(!(await page.$(".pcl")), "left in the middle of it: nothing stays behind");

  // switched off while the page is elsewhere: what the page remembers is old now
  pc.off();
  await sleep(800);
  await go("#/pc");
  check(await is("off") && /nicht erreichbar/.test(await says()), "PC off: says what to do");
  await tap(".pcl-tap");
  check(await until(async () => !(await page.$(".pcl"))) && !!(await page.$(".pc-monitor.s-off")), "tapped away, the page is underneath");

  // a fresh page, so that nothing is known yet
  pcMode = "cut";
  await page.reload({ waitUntil: "domcontentloaded" });
  check(await is("error", 8000) && /Keine Verbindung/.test(await says()), "not reachable: said calmly, with retry");
  pcMode = "";
  await pc.online();
  await tap(".pcl .btn");
  check(await until(async () => !!(await page.$(".pc-games")), 8000), "retry brings the page");

  pcMode = "slow";
  await page.reload({ waitUntil: "domcontentloaded" });
  check(await is("searching", 8000), "while loading: searching");
  check(await is("timeout", 16000) && /länger/.test(await says()), "after 12 s: says so");
  check(await until(async () => !!(await page.$(".pc-games")), 10000), "and the late answer still arrives");
  pcMode = "";
  pc.off();
} catch (e) {
  check(false, e.message);
}
check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
