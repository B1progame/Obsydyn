// A browser with a valid session but another device key must never seal or open with the wrong key.
// Fresh local server with BOOTSTRAP_INVITE=dev-bootstrap-invite. BASE=http://localhost:8893
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE ?? "http://localhost:8893";
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
let bad = 0;
const check = (ok, m) => { if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + m); };
const click = (p, re) => p.evaluate((r) => [...document.querySelectorAll("a, button")].find((e) => new RegExp(r, "i").test(e.textContent)).click(), re);
try {
  const safari = await browser.createBrowserContext(), app = await browser.createBrowserContext();
  const p = await safari.newPage();
  const cdp = await p.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await p.evaluateOnNewDocument(() => localStorage.setItem("lang", "de"));
  await p.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await p.type("#u", "alice"); await p.type("#d", "Alice"); await p.click(".auth-card button.primary");
  await p.waitForSelector("#i"); await p.type("#i", "dev-bootstrap-invite"); await p.click(".auth-card button.primary");
  await p.waitForSelector(".auth-who"); await p.click(".auth-card button.primary");
  await p.waitForSelector(".dock", { timeout: 15000 });
  const me = (page) => page.evaluate(() => fetch("/api/me").then((r) => r.json()));
  const first = await me(p);

  // the home screen app: the cookie comes along, the key does not
  await app.setCookie(...(await safari.cookies()));
  const q = await app.newPage();
  await q.evaluateOnNewDocument(() => localStorage.setItem("lang", "de"));
  await q.goto(BASE + "/", { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 1500));
  const second = await me(q);
  check(second.deviceId !== first.deviceId, "the second browser became a device of its own");
  check(second.approved === false && !(await q.$(".dock")), "it waits for approval instead of showing unreadable chats");
  check((await me(p)).deviceId === first.deviceId, "the first browser keeps its session and device");
  const r = await p.evaluate((id) => fetch("/api/devices/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: id, id }) }).then((x) => x.status), second.deviceId);
  check(r === 200, "the first browser approves it");
  await q.reload({ waitUntil: "networkidle0" });
  check(!!(await q.waitForSelector(".dock", { timeout: 8000 }).catch(() => null)), "after that the app opens");
  check((await me(q)).deviceId === second.deviceId, "and stays the same device after a reload");
} catch (e) { bad++; console.log("FAIL " + String(e.message ?? e).slice(0, 300)); }
await browser.close();
process.exit(bad ? 1 : 0);
