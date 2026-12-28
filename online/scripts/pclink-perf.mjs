// Frame times of the connecting picture on a phone with the processor slowed six times. Also reduced motion.
import { sleep, until, signedIn, fakePc } from "./pclink-common.mjs";

const { browser, page, cdp } = await signedIn();
const go = (hash) => page.evaluate((h) => (location.hash = h), hash);
let slow = false;
await page.setRequestInterception(true);
page.on("request", (r) => { if (slow && new URL(r.url()).pathname === "/api/pc") return; r.continue(); });
const pc = await fakePc();
await go("#/link/" + pc.code);
await page.waitForSelector(".pair button.primary");
await page.click(".pair button.primary");
await pc.connect();
await pc.share(page);
await sleep(1000);
// every frame while a picture is on the page, by state
await page.evaluateOnNewDocument(() => {
  let last = 0;
  window.__frames = {};
  const tick = (now) => {
    const s = document.querySelector(".pcl")?.dataset.state;
    if (s && last) (window.__frames[s] ??= []).push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
const report = async (label) => {
  const all = await page.evaluate(() => { const f = window.__frames; window.__frames = {}; return f; });
  for (const [s, f] of Object.entries(all)) {
    const v = [...f].sort((a, b) => a - b), q = (p) => v[Math.min(v.length - 1, Math.floor(v.length * p))].toFixed(1);
    console.log(`frames ${label} ${s}: ${v.length} frames, median ${q(0.5)} ms, p95 ${q(0.95)} ms, worst ${q(1)} ms, over 20 ms: ${v.filter((x) => x > 20).length}`);
  }
};
for (const rate of [1, 6]) {
  slow = true;
  await go("#/home");
  await page.reload({ waitUntil: "domcontentloaded" });
  await sleep(1500);
  await page.evaluate(() => sessionStorage.removeItem("pclink"));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  await go("#/pc");
  await until(() => page.$(".pcl"));
  await page.evaluate(() => (window.__frames = {}));
  await sleep(3000);
  await report(`x${rate} loading`);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  // the page now knows nothing yet: let the answer through and measure the success part
  slow = false;
  await page.reload({ waitUntil: "networkidle0" });
  await go("#/home");
  await sleep(1500);
  for (const [label, key] of [["full", null], ["short", "1"]]) {
    await page.evaluate((k) => (k ? sessionStorage.setItem("pclink", k) : sessionStorage.removeItem("pclink")), key);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await page.evaluate(() => (window.__frames = {}));
    await go("#/pc");
    await sleep(2500);
    await report(`x${rate} ${label}`);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await go("#/home");
    await sleep(500);
  }
}
await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
await page.evaluate(() => sessionStorage.removeItem("pclink"));
await go("#/pc");
await until(() => page.$(".pcl"));
const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest(".pcl")).map((a) => a.animationName ?? a.transitionProperty));
console.log((moving.every((n) => /gone|opacity/.test(n)) ? "ok   " : "FAIL ") + "reduced motion: only fades " + JSON.stringify(moving));
await sleep(1500);
console.log((!(await page.$(".pcl")) ? "ok   " : "FAIL ") + "reduced motion: gone by itself");
pc.off();
await browser.close();
