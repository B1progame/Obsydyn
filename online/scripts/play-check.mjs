// "Send a game": the list from the own PC, the card in the chat, and Play that asks before the own PC starts it.
//   node scripts/play-check.mjs <address of a served build> [folder for pictures]
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync } from "node:fs";
const base = process.argv[2], out = process.argv[3];
if (out) mkdirSync(out, { recursive: true });
const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].find(existsSync);
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ["--mute-audio"] });
let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (const [w, h, phone] of [[390, 844, true], [1280, 800, false]]) {
    const page = await browser.newPage();
    page.on("pageerror", (e) => { bad++; console.log("FAIL page error", e.message); });
    await page.setViewport({ width: w, height: h, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1 });
    await page.goto(base + "/?demo#/chats/mia", { waitUntil: "load" });
    const shot = async (n) => { if (out) { await sleep(500); await page.screenshot({ path: `${out}/play-${w}-${n}.png` }); } };
    await page.waitForSelector(".composer .plus", { timeout: 15000 }); await sleep(1500);
    await page.click(".composer .plus"); await page.waitForSelector(".pop .sendgame"); await shot("1-menu");
    await page.click(".pop .sendgame");
    await page.waitForSelector(".mygames button", { timeout: 8000 });
    const names = await page.$$eval(".mygames button", (all) => all.map((b) => b.innerText.trim()));
    check(names.length >= 5, `list of my PC's games (${names.length})`); await shot("2-list");
    await page.type(".sheet .search", "rock"); await sleep(300);
    check((await page.$$(".mygames button")).length === 1, "search narrows the list");
    await page.click(".mygames button"); await sleep(1500);
    const card = await page.$$eval("button.dare", (all) => all.at(-1)?.innerText.replace(/\s+/g, " "));
    check(/Rocket League/.test(card ?? "") && /(On your PC|Auf deinem PC)/.test(card ?? ""), "card: " + card);
    await shot("3-card");
    check(!(await page.$(".confirm-start")), "nothing is asked or started before the tap");
    await page.evaluate(() => [...document.querySelectorAll("button.dare")].at(-1).click());
    await page.waitForSelector(".confirm-start", { timeout: 5000 });
    check(true, "asks once before it starts"); await shot("4-confirm");
    await page.click(".confirm-start"); await sleep(2500);
    check(await page.evaluate(() => /(Starting Rocket League|Rocket League wird gestartet)/.test(document.body.innerText)), "the own PC answers: starting");
    check(await page.evaluate(() => /(Playing now|Läuft gerade)/.test(document.body.innerText)), "the card says it is running");
    await shot("5-started");
    await page.evaluate(() => { location.hash = "#/chats"; }); await sleep(900);
    check(await page.evaluate(() => /Rocket League/.test(document.body.innerText)), "the list of chats names the game");
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing wider than the screen");
    await page.close();
  }
} finally { await browser.close(); }
console.log(bad ? bad + " failed" : "all good");
process.exit(bad ? 1 : 0);
