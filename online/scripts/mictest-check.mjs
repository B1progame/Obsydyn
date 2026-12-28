// The microphone test page: fake microphone, a page that pretends to be hidden. BASE=http://localhost:8795
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE ?? "http://localhost:8795";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const run = async (kind, mute) => {
  const p = await b.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => { localStorage.setItem("lang", "de"); window.__v = "visible"; Object.defineProperty(document, "visibilityState", { get: () => window.__v });
    const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async (c) => (window.__s = await g(c)); });
  await p.goto(BASE + "/mic-test.html", { waitUntil: "networkidle0" });
  if (kind === 1 && !mute) check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out at 390");
  await p.click(`[data-run="${kind}"]`);
  await sleep(4000);
  if (kind === 3) { await p.click("#pipGo"); await sleep(500); }
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/mictest-${kind}.png` });
  const vis = (v) => p.evaluate((v) => { window.__v = v; document.dispatchEvent(new Event("visibilitychange")); }, v);
  await vis("hidden");
  if (mute) await p.evaluate(() => { window.__s.getAudioTracks()[0].enabled = false; });
  await sleep(13000);
  await vis("visible");
  await sleep(1000);
  const text = await p.$eval("#r" + kind, (e) => e.textContent);
  check(mute ? /^Geht nicht: /.test(text) : /^Geht: /.test(text), `${kind}${mute ? " silenced" : ""}: ${text}`);
  check(await p.evaluate(() => window.__s.getTracks().every((x) => x.readyState === "ended") && document.getElementById("live").hidden), "the microphone is closed afterwards");
  check(!errors.length, "no errors " + errors.join(" / "));
  await p.close();
};
await run(1, false); await run(1, true); await run(2, false); await run(3, false);
await b.close();
console.log(failed ? failed + " FAILED" : "all passed");
process.exit(failed ? 1 : 0);
