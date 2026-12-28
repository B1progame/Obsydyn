// The service worker: a push (which carries nothing) shows one notification without names or text, and
// stays silent while the page is in view. Headless Chrome keeps no notifications, so showNotification is
// recorded inside the worker and the push event is raised there. BASE=http://localhost:8790
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8790";
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
await browser.defaultBrowserContext().overridePermissions(BASE, ["notifications"]);
const page = await browser.newPage();
await page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; });
const worker = await (await browser.waitForTarget((t) => t.type() === "service_worker", { timeout: 10000 })).worker();
const push = () => worker.evaluate(async () => {
  const shown = [];
  self.registration.showNotification = async (title, options) => { shown.push(title + " | " + options.body); };
  const jobs = [], event = new Event("push");
  event.waitUntil = (p) => jobs.push(p);
  self.dispatchEvent(event);
  await Promise.all(jobs);
  return shown;
});
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const inView = await push();
check(inView.length === 0, "silent while the page is in view");
await page.goto("about:blank");
const away = await push();
check(away.length === 1 && /^Obsydyn Online \| (Something new happened|Es gibt etwas Neues)$/.test(away[0]), "otherwise one general notification: " + (away.join(" / ") || "none"));
await browser.close();
process.exit(failed ? 1 : 0);
