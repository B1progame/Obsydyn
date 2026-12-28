// Frames of the connecting picture, by stopping its animations at set moments. OUT=folder, BASE=…
import { mkdirSync } from "node:fs";
import { sleep, until, signedIn, fakePc } from "./pclink-common.mjs";

const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });
const { browser, page } = await signedIn();
await page.evaluateOnNewDocument(() => {
  const real = window.setTimeout;
  // the success part is not taken away while it is being looked at
  window.setTimeout = (fn, ms, ...a) => (sessionStorage.getItem("hold") && (ms === 900 || ms === 400) ? 0 : real(fn, ms, ...a));
  const freeze = () => {
    if (sessionStorage.getItem("hold")) for (const a of document.getAnimations()) if (a.effect?.target?.closest(".pcl") && a.playState === "running") a.pause();
    requestAnimationFrame(freeze);
  };
  requestAnimationFrame(freeze);
});
let slow = false;
await page.setRequestInterception(true);
page.on("request", (r) => {
  const p = new URL(r.url()).pathname;
  if (p === "/api/pc" && slow === "cut") return void r.abort();
  if (p === "/api/pc" && slow) return;
  r.continue();
});
await page.reload({ waitUntil: "networkidle0" });
const go = (hash) => page.evaluate((h) => (location.hash = h), hash);
const is = (s, ms) => until(() => page.evaluate((s) => document.querySelector(".pcl")?.dataset.state === s, s), ms);
const at = (ms) => page.evaluate((ms) => { for (const a of document.getAnimations()) if (a.effect?.target?.closest(".pcl")) { a.pause(); a.currentTime = ms; } }, ms);
let size = "phone";
async function frames(name, times, whole) {
  for (const [i, ms] of times.entries()) {
    await at(ms);
    await sleep(40);
    const el = await page.$(whole ?? ".pcl");
    await el?.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const b = await el?.boundingBox();
    if (!b) { console.log("FAIL gone", name, size, i, await page.evaluate(() => [location.hash, document.querySelector(".pcl")?.outerHTML.slice(0, 200), sessionStorage.getItem("hold"), sessionStorage.getItem("pclink")])); return; }
    await page.screenshot({ path: `${OUT}/${size}-${name}-${String(i).padStart(3, "0")}.png`, clip: { x: b.x - 10, y: b.y - 10, width: b.width + 20, height: b.height + 20 } });
  }
}
const spread = (n, end) => Array.from({ length: n }, (_, i) => Math.round((i * end) / (n - 1)));
const video = process.env.VIDEO === "1";
const hold = (on) => page.evaluate((on) => (on ? sessionStorage.setItem("hold", "1") : sessionStorage.removeItem("hold")), on);

async function round(withLate) {
  const pc = await fakePc();
  await hold(true);
  // hold the code question back for a moment to see the search
  await go("#/link/" + pc.code);
  await is("asking");
  await sleep(300);
  await frames("2-asking", spread(8, 3600), "section.panel");
  await page.click(".pair button.primary");
  await is("waiting");
  await sleep(300);
  await frames("3-waiting", video ? spread(60, 4400) : spread(8, 4400));
  if (withLate) { await is("timeout", 60000); await sleep(500); await frames("7-late-link", [0], "section.panel"); }
  await pc.connect();
  await is("joined", 30000);
  await frames("4-joined-link", spread(8, 900));
  await pc.share(page);
  await sleep(500);

  // loading: the question for the PCs is held back
  slow = true;
  await hold(false);
  await page.evaluate(() => sessionStorage.removeItem("pclink"));
  await hold(true);
  await go("#/pc");
  await page.reload({ waitUntil: "domcontentloaded" });
  await is("searching", 10000);
  await sleep(500);
  await frames("1-searching", video ? spread(61, 3000) : spread(8, 3000));
  slow = false;

  await page.reload({ waitUntil: "domcontentloaded" });
  await is("joined", 10000);
  await sleep(300);
  await frames("5-joined-mypc", video ? spread(28, 899) : [0, 120, 250, 380, 500, 590, 670, 750, 820, 899]);
  await hold(false);
  await go("#/home");
  await page.evaluate(() => sessionStorage.setItem("pclink", "1"));
  await hold(true);
  await go("#/pc");
  await is("joined", 10000);
  await frames("6-short", [0, 60, 120, 180, 240, 300, 350, 399]);
  await hold(false);
  await go("#/home");
  pc.off();
  await sleep(900);
  await go("#/pc");
  await is("off", 10000);
  await sleep(600);
  await frames("8-off", [0]);
  slow = "cut";
  await page.reload({ waitUntil: "domcontentloaded" });
  await is("error", 10000);
  await sleep(500);
  await frames("9-error", [0]);
  slow = false;
  await go("#/home");
  await page.reload({ waitUntil: "networkidle0" });
  const no = await fakePc("Laptop");
  await hold(true);
  await go("#/link/" + no.code);
  await is("asking");
  await page.click(".pair .btn:not(.primary)");
  await is("refused");
  await frames("7-refused", spread(8, 700));
  await hold(false);
  await go("#/home");
  // take the PC away again, so that the next round starts like the first
  await page.evaluate(async () => { const me = await (await fetch("/api/me")).json(); for (const d of me.devices) if (/Gaming|Laptop/.test(d.label)) await fetch("/api/devices/" + d.id, { method: "DELETE" }); });
  await page.reload({ waitUntil: "networkidle0" });
}
try {
  await round(true);
  if (!video) {
    size = "wide";
    await page.setViewport({ width: 1280, height: 800 });
    await round(false);
  }
  console.log("ok   frames");
} catch (e) {
  console.log("FAIL " + e.stack);
}
await browser.close();
