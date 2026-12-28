// Signing out: passkey sign-in, with and without notifications, a hanging push manager, an unreachable
// server, a second tab, the reload afterwards and leaving the demo. Fresh local state, BASE=http://localhost:8790
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8790";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
await browser.defaultBrowserContext().overridePermissions(BASE, ["notifications"]);
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(200); } return false; };

const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.evaluateOnNewDocument(() => localStorage.setItem("lang", "de"));
const cdp = await page.createCDPSession();
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
const text = (p = page) => p.evaluate(() => document.body.innerText);
const click = async (re, p = page) => {
  const found = await until(() => p.evaluate((r) => { const el = [...document.querySelectorAll("button, a")].find((e) => new RegExp(r, "i").test(e.textContent.trim()) && !e.disabled); el?.click(); return !!el; }, re));
  if (!found) throw new Error("no control " + re + " on " + (await text(p)).slice(0, 300));
};
const signedIn = (p = page) => p.evaluate(async () => (await fetch("/api/me")).status === 200);
const onProfile = async () => { await page.goto(BASE + "/#/profile", { waitUntil: "networkidle0" }); await sleep(500); };
const signedOutPage = (p = page) => until(async () => (await p.evaluate(() => location.hash)) === "#/signin" && !(await p.$(".dock")));

await page.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
for (const [field, value] of [["#u", "alice"], ["#i", "dev-bootstrap-invite"]]) {
  await page.waitForSelector(field);
  await page.type(field, value);
  if (field === "#u") await page.type("#d", "Alice");
  await page.click(".auth-card button.primary");
}
await page.waitForSelector(".auth-who");
await page.click(".auth-card button.primary");
await page.waitForSelector(".dock", { timeout: 15000 }); await page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => page.keyboard.press("Escape")).catch(() => {}); // the first-run notes
check(await until(() => signedIn()), "registered with a passkey");
const signIn = async () => {
  await page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await click("Passkey");
  return until(async () => !!(await page.$(".dock")));
};

// 1: from the profile page, notifications off
await onProfile();
await click("^Abmelden$");
check(await signedOutPage(), "profile page: sign-out shows the sign-in page");
check((await text()).includes("Du bist abgemeldet"), "and says so");
check(!(await signedIn()), "the session is gone on the server");
await page.reload({ waitUntil: "networkidle0" });
check(!(await page.$(".dock")) && !(await signedIn()), "a reload does not sign in again");

// 2: notifications on, the browser's push manager never answers; a second tab is open
check(await signIn(), "signed in again");
const second = await browser.newPage();
await second.goto(BASE + "/#/home", { waitUntil: "networkidle0" });
await page.bringToFront();
await onProfile();
await page.evaluate(() => {
  localStorage.setItem("notify", "1");
  ServiceWorkerContainer.prototype.getRegistration = () => new Promise(() => {});
  ServiceWorkerContainer.prototype.register = () => new Promise(() => {});
});
await click("^Abmelden$");
check(await signedOutPage(), "a silent push manager does not hold up the sign-out");
check(await signedOutPage(second), "the other tab signs out too");
await second.close();

// 3: the server cannot be reached
check(await signIn(), "signed in again");
await onProfile();
await page.setOfflineMode(true);
await click("^Abmelden$");
check(await until(async () => (await text()).includes("Abmelden hat nicht geklappt")), "offline: a clear error");
check(!!(await page.$(".dock")), "and the page still shows the account");
await page.setOfflineMode(false);
await page.goto(BASE + "/#/settings", { waitUntil: "networkidle0" });
await sleep(500);
await click("^Abmelden$");
check(await signedOutPage(), "back online: sign-out from settings works");

// 4: leaving the demo with and without an account open
check(await signIn(), "signed in again");
await page.goto(BASE + "/?demo#/settings", { waitUntil: "networkidle0" });
await sleep(800);
await click("Demo verlassen");
check(await until(async () => (await text()).includes("Du bist in deinem Konto noch angemeldet")), "leaving the demo says the account is still open");
await onProfile();
await click("^Abmelden$");
await signedOutPage();
await page.goto(BASE + "/?demo#/settings", { waitUntil: "networkidle0" });
await sleep(800);
await click("Demo verlassen");
check(await until(async () => (await text()).includes("Demo verlassen.")) && !(await page.$(".dock")), "without an account the demo just closes");

await browser.close();
console.log(failed ? failed + " FAILED" : "ALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
