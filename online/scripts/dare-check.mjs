// A dare after a crash: new words and the new score every time, a card instead of an address, one tap to the same course.
//   node scripts/dare-check.mjs <address of a served build> [folder for pictures]
import puppeteer from "puppeteer-core";
import { existsSync } from "node:fs";
const base = process.argv[2], out = process.argv[3], part = process.argv[4] ?? ""; // part: "a", "b" or both
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].find(existsSync);
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ["--mute-audio"] });
let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => { bad++; console.log("FAIL page error", e.message); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(base + "/?demo#/play/orbit", { waitUntil: "load" });
  const shot = (n) => out && page.screenshot({ path: `${out}/${n}.png` });
  const run = async (game) => {
    await page.evaluate((g) => { location.hash = "#/play/" + g; }, game);
    await page.waitForSelector("canvas", { timeout: 15000 }); await sleep(1500);
    // Welle is forgiving enough to fly on for long without a finger: its own clock is moved by hand
    if (game === "pendel") await page.evaluate(() => { const g = document.querySelector(".pendel").pendel; g.manual(true); g.start(); g.auto(true); g.advance(3); g.auto(false); for (let i = 0; i < 4000 && g.peek().run.alive; i++) g.advance(0.1); g.advance(1.2); g.manual(false); });
    // Orbit flies on for long by itself too: a finger that never lets go ends the run
    else { await page.touchscreen.tap(195, 420); await sleep(1500); await page.touchscreen.touchStart(195, 420); }
    await page.waitForFunction(() => [...document.querySelectorAll("button.menu")].some((b) => /herausfordern|Challenge/.test(b.textContent) && b.offsetParent), { timeout: 45000 });
    if (game !== "pendel") await page.touchscreen.touchEnd();
    await sleep(500);
    await page.evaluate(() => [...document.querySelectorAll("button.menu")].find((b) => /herausfordern|Challenge/.test(b.textContent)).click());
    await page.waitForSelector(".friends button", { timeout: 5000 });
    await page.click(".friends button");
    await page.waitForSelector(".composer textarea", { timeout: 8000 }); await sleep(700);
    return page.$eval(".composer textarea", (x) => x.value);
  };
  if (part !== "b") {
  const one = await run("orbit"); console.log("    ", one);
  check(/Orbit/.test(one) && /\d/.test(one) && !/https?:/.test(one), "words with score and without an address");
  check(!!(await page.$(".dare.waiting")), "the course waits as a card above the input"); await shot("dare-1-input");
  const two = await run("orbit"); console.log("    ", two);
  check(two !== one && !two.includes(one), "a second crash replaces the old words");
  await page.click(".composer .send"); await sleep(900);
  const sent = await page.$$eval(".bubble.mine", (all) => all.at(-1).innerText);
  check(!/https?:/.test(sent) && /Orbit/.test(sent), "the bubble shows no address"); await shot("dare-2-sent");
  check(!(await page.$(".dare.waiting")), "the card above the input is gone after sending");
  const href = await page.$$eval(".bubble.mine a.dare", (all) => all.at(-1)?.getAttribute("href"));
  check(/^#\/play\/orbit-\d+$/.test(href ?? ""), "the card carries the flown course");
  await page.evaluate(() => [...document.querySelectorAll(".bubble.mine a.dare")].at(-1).click()); await sleep(1500);
  check(await page.evaluate((h) => location.hash === h && !!document.querySelector("canvas"), href), "one tap opens the same course in this window");
  await page.evaluate(() => { location.hash = "#/chats"; }); await sleep(900);
  check(!(await page.evaluate(() => /https?:/.test(document.body.innerText))), "the list of chats shows no address either"); await shot("dare-3-list");
  }
  if (part !== "a") {
  // Welle (inside: pendel): its own words and card, under the new name
  const wave = await run("pendel"); console.log("    ", wave);
  check(/Welle|Wave/.test(wave) && !/pendel|pendulum|https?:/i.test(wave) && /\d/.test(wave), "Welle sends its name and score, no address");
  await page.click(".composer .send"); await sleep(900);
  const link = await page.$$eval(".bubble.mine a.dare", (all) => all.at(-1)?.getAttribute("href"));
  check(/^#\/play\/pendel-\d+$/.test(link ?? ""), "the card carries the flown Welle course");
  const flow = await run("flow"); console.log("    ", flow);
  check(/Flow/.test(flow), "Flow sends its own card too");
  await page.$eval(".composer textarea", (x) => { x.value = "Kommst du heute?"; x.dispatchEvent(new Event("input", { bubbles: true })); });
  check((await run("flow")) === "Kommst du heute?", "typed words are never replaced");
  await page.click(".dare .off"); await sleep(300);
  check(!(await page.$(".dare.waiting")), "the card can be taken away");
  }
} catch (e) { bad++; console.log("FAIL stopped:", e.message); } finally { await browser.close(); }
console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
