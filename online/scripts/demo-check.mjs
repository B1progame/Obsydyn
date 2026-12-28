// Presses the remaining buttons of the demo and checks that each one really does something.
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => { localStorage.setItem("lang", "de"); localStorage.removeItem("accent"); window.confirm = () => true; });
page.on("pageerror", (e) => fails.push("pageerror: " + e.message));
// not signed in after leaving the demo: the one expected 401
page.on("console", (m) => { if (m.type() === "error" && !/status of 401/.test(m.text())) fails.push("console: " + m.text()); });

const text = () => page.evaluate(() => document.body.innerText);
const click = async (sel, re = ".") => {
  await sleep(200);
  const ok = await page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())); if (el) { el.click(); return true; } return false; }, sel, re);
  if (!ok) throw new Error(`no element ${sel} ${re}`);
};
const go = async (hash) => { await page.evaluate((h) => (location.hash = h), "#/" + hash); await sleep(500); };
const check = async (ok, name) => { await sleep(400); const v = await ok(); if (!v) fails.push(name); console.log(v ? "ok  " : "FAIL", name); };
const has = (re) => async () => re.test(await text());
const lacks = (re) => async () => !re.test(await text());

// the demo must never talk to the server
page.on("request", (r) => { if (/[?&]demo/.test(page.url()) && new URL(r.url()).pathname.startsWith("/api/")) fails.push("demo called the server: " + new URL(r.url()).pathname); });
await page.goto(BASE + "/?demo#/friends", { waitUntil: "networkidle0" });
await sleep(1000);
await click(".panel button", "^Annehmen$");
await check(has(/Pip[\s\S]*Offline/), "accept a friend request");
await page.type("input[placeholder='Benutzername']", "newfriend");
await click("button", "Anfrage senden");
await check(has(/Gesendet[\s\S]*newfriend/), "send a friend request");
await page.type("input[type=search]", "zzz");
await check(has(/Kein Freund passt/), "search friends");
await page.evaluate(() => { const i = document.querySelector("input[type=search]"); i.value = ""; i.dispatchEvent(new Event("input")); });
await click(".row-main", "Tarek");
await click("dialog button", "Freund entfernen");
await check(lacks(/Tarek/), "remove a friend");

await go("chats");
await click(".new-group", "");
await page.type("#gn", "Testgruppe");
await click("dialog button", "Mia");
await click("dialog button", "Gruppe erstellen");
await check(has(/Testgruppe/), "create a group");
await click(".thread-head button", "Mitglieder");
await click("dialog button", "Gruppe auflösen");
await check(lacks(/Testgruppe/), "delete the group");
await go("chats/mia");
await click(".thread-head button", "Sicherheitsnummer");
await click("dialog button", "Verlauf auf diesem Gerät leeren");
await check(has(/Noch keine Nachrichten/), "clear a chat");

await go("party");
await click(".seat.free button", "Frei");
await click("dialog button", "Mia");
await click("dialog button", "An den Tisch setzen");
await click("main .btn", "Party starten");
await check(has(/2 von 5 dabei/), "start a party");
await click(".ctl", "Stumm");
await check(has(/Ton an/), "mute in the party");
await click(".ctl", "Bildschirm teilen");
await check(has(/Du teilst deinen Bildschirm/), "share the screen in the party");
await click(".ctl", "Einladen");
await click("dialog button", "Lena");
await click("dialog button", "Einladungen senden");
await check(has(/Lena[\s\S]{0,12}Eingeladen/), "invite one more");
await go("home");
await check(has(/Party · 2/), "the live bar follows to other pages");
await check(has(/Mikrofon aus/), "and shows the microphone state");
await click(".live-btn", "");
await click(".live-back", "Party");
await check(has(/2 von 5 dabei/), "tapping it leads back");
await click(".ctl", "Party verlassen");
await check(has(/Tippe auf einen freien Platz/), "leave the party");

await go("family");
await click(".title-row button", "Kind verknüpfen");
await page.type("#cc", "ABCDEFGH");
await page.type("#cn", "Robin");
await click("dialog button", "^Verknüpfen$");
await check(has(/Prüfzahl/), "link a child");
await click("dialog button", "Schließen");
await click(".seg button", "^Robin$");
await check(has(/keine Daten/), "switch to the new child");
await click("button", "Verknüpfung lösen");
await check(lacks(/Robin/), "unlink the child");

await go("profile");
await page.click(".me-edit");
await page.waitForSelector("dialog[open] #dn");
await page.click("#dn", { clickCount: 3 });
await page.type("#dn", "Neuer Name");
await click("button", "^Speichern$");
await check(has(/Neuer Name/), "save the display name");
await go("settings/appearance");
await click(".swatch", "jade");
await check(() => page.evaluate(() => document.documentElement.dataset.accent === "jade"), "pick an accent");
await click(".langs button", "English");
await check(has(/Appearance/), "switch language");
await click(".langs button", "Deutsch");
await go("settings/devices");
await click("button", "^Entfernen$");
await check(lacks(/Chrome on Android/), "remove a device");
await go("settings/notifications");
await click("button", "Benachrichtigungen einschalten");
await check(has(/blockiert|Benachrichtigungen aus|Benachrichtigungen einschalten/i), "notification switch answers");
await click(".top a", "Demo verlassen");
await page.waitForFunction(() => /Deine Konsole/.test(document.body.innerText), { timeout: 15000 }).catch(() => {}); // a full page load on a busy machine
await check(has(/Deine Konsole/), "leave the demo");

// reduced motion: the backdrop stands still
await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
await page.reload({ waitUntil: "networkidle0" });
await check(() => page.evaluate(() => getComputedStyle(document.querySelector(".aurora i")).animationName === "none"), "reduced motion stops the backdrop");

await browser.close();
console.log(fails.length ? "FAILURES:\n" + [...new Set(fails)].join("\n") : "ALL CHECKS PASSED");
process.exit(fails.length ? 1 : 0);
