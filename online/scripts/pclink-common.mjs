// Shared by pclink-check.mjs: one signed-in browser and a pretend PC that talks to the server like the app does.
import puppeteer from "puppeteer-core";
import { b64url, generateKeyPair, sealJson } from "../web/src/lib/crypto.ts";

export const BASE = process.env.BASE ?? "http://localhost:8797";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(100); } return false; };
const json = (path, body, token, method = "POST") => fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());

export async function signedIn({ width = 390, height = 844, lang = "de" } = {}) {
  const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: width < 700, hasTouch: width < 700 });
  await page.evaluateOnNewDocument((l) => { localStorage.setItem("lang", l); }, lang);
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await page.waitForSelector("#u");
  await page.type("#u", "player"); await page.type("#d", "Player");
  await page.click(".auth-card button.primary");
  await page.waitForSelector("#i"); await page.type("#i", "dev-bootstrap-invite");
  await page.click(".auth-card button.primary");
  await page.waitForSelector(".auth-who");
  await page.click(".auth-card button.primary");
  await page.waitForSelector(".dock", { timeout: 15000 });
  await page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => page.keyboard.press("Escape")).catch(() => {});
  return { browser, page, cdp };
}

export async function fakePc(label = "Gaming-PC") {
  const key = generateKeyPair();
  const start = await json("/api/app/device/start", { devicePub: b64url(key.pub), label });
  let token = "", socket;
  return {
    code: start.userCode,
    /** after the yes on the website: fetch the token and connect, like the app */
    async connect() {
      // the yes may still be on its way to the server
      for (let i = 0; i < 20 && !token; i++) {
        token = (await json("/api/app/device/token", { deviceCode: start.deviceCode })).token ?? "";
        if (!token) await sleep(500);
      }
      if (!token) throw new Error("the pretend PC got no token");
      await this.online();
    },
    async online() {
      socket = new WebSocket(BASE.replace("http", "ws") + "/api/ws", { headers: { authorization: "Bearer " + token } });
      await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
    },
    off() { socket?.close(); },
    /** the sealed list of games, for every browser of the account */
    async share(page) {
      const devices = await page.evaluate(async () => (await (await fetch("/api/me")).json()).devices);
      const snapshot = { t: "pc", v: 1, name: label, at: Date.now(), allowStart: true, running: null, drives: [{ name: "C:", free: 2e11, total: 1e12 }], downloads: [], games: [{ id: "g1", title: "Celeste", min: 760 }, { id: "g2", title: "Rocket League", min: 4210 }, { id: "g3", title: "Portal 2", min: 610 }] };
      const copies = devices.filter((d) => !d.revoked && d.approved !== 0 && !/Gaming|Laptop/.test(d.label)).map((d) => ({ device: d.id, blob: sealJson(snapshot, key, d.pub) }));
      const r = await json("/api/pc/snapshot", { copies }, token, "PUT");
      if (!r.ok) throw new Error("snapshot " + JSON.stringify(r));
    },
  };
}
