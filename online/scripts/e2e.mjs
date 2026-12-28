// Local end-to-end run with two virtual users, real passkeys (virtual authenticator), real worker. Writes screenshots.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:8787";
const OUT = join(import.meta.dirname, "..", "..", "review", "online", "shots5", "e2e");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("•", ...a);
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); log(ok ? "ok  " : "FAIL", msg); };

const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--auto-select-desktop-capture-source=Entire screen", "--no-first-run"],
});

async function user(name, lang = "de") {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["camera", "microphone", "clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument((l) => { try { if (!localStorage.getItem("lang")) localStorage.setItem("lang", l); } catch {} }, lang);
  page.on("pageerror", (e) => fails.push(name + " pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|Push API in incognito/.test(m.text())) fails.push(name + " console: " + m.text()); });
  page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400 && r.status() !== 401) log(name, "HTTP", r.status(), r.url().replace(BASE, "")); });
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  const auth = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const { authenticatorId } = auth;
  return { page, ctx, name, cdp, authenticatorId };
}
const shot = async (u, n) => { await sleep(700); await u.page.screenshot({ path: join(OUT, `${n}.png`) }); };
const text = (u) => u.page.evaluate(() => document.body.innerText);
const clickText = async (u, sel, re) => {
  const ok = await u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())); if (el) { el.click(); return true; } return false; }, sel, re);
  if (!ok) throw new Error(u.name + ": no element " + sel + " " + re);
};
const go = async (u, hash) => { await u.page.goto(BASE + "/" + hash); await sleep(700); };
const videos = (u, sel) => u.page.evaluate((s) => [...document.querySelectorAll(s)].map((v) => v.videoWidth), sel);
const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(300); } return false; };

// the info page is shown once per account; it has to be read and closed like a person would
const seenInfo = async (u) => {
  const b = await u.page.waitForSelector("dialog[open] .sheet button.primary", { timeout: 4000 }).catch(() => null);
  if (b) { await b.click(); await until(async () => !(await u.page.$("dialog[open]"))); }
};

async function register(u, username, invite, display) {
  await u.page.goto(BASE + "/", { waitUntil: "networkidle0" });
  await clickText(u, "a", "Konto erstellen|Create account");
  await u.page.waitForSelector("#u");
  await u.page.type("#u", username);
  await u.page.type("#d", display);
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector("#i");
  await u.page.type("#i", invite);
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".auth-who");
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".dock", { timeout: 15000 }); await seenInfo(u);
}

const alice = await user("alice");
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
check((await text(alice)).includes("Alice"), "alice registered with bootstrap invite and is signed in");

await go(alice, "#/admin");
await alice.page.type(".inv-note input", "Bob");
await alice.page.click(".inv .toggle input"); // bob is in at once
await clickText(alice, "button", "Einladung erstellen");
await alice.page.waitForSelector(".ticket code");
const invite = await alice.page.$eval(".ticket code", (e) => e.textContent);
check(/^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(invite), "admin invite code created");

const bob = await user("bob");
await alice.page.bringToFront();
await clickText(alice, ".ticket button", "Link kopieren");
await sleep(500);
const inviteUrl = await alice.page.evaluate(() => navigator.clipboard.readText());
check(inviteUrl === `${BASE}/#/join/${invite}` && !!(await alice.page.$(".ticket .qr path")), "the invitation comes as a link and a QR code");
// bob comes through the link: nothing to type, and the code is gone from the address
await bob.page.goto(inviteUrl, { waitUntil: "networkidle0" });
await bob.page.waitForSelector("#u");
check(!bob.page.url().includes(invite) && /Du bist eingeladen/.test(await text(bob)), "the link opens the sign-up and leaves the address bar");
await bob.page.type("#u", "bobby");
await bob.page.type("#d", "Bobby");
await bob.page.click(".auth-card button.primary");
await bob.page.waitForSelector("#i");
check((await bob.page.$eval("#i", (e) => e.value)) === invite, "the code is already filled in");
await bob.page.click(".auth-card button.primary");
await bob.page.waitForSelector(".auth-who");
await bob.page.click(".auth-card button.primary");
await bob.page.waitForSelector(".dock", { timeout: 15000 }); await seenInfo(bob);
check((await text(bob)).includes("Bobby") && (await bob.page.evaluate(() => localStorage.getItem("invite"))) === null, "bob registered through the link, and the code is used up");
// several at once, one of them taken back
await alice.page.reload({ waitUntil: "networkidle0" });
await alice.page.waitForSelector(".inv-nums input");
await alice.page.type(".inv-note input", "Schule");
await alice.page.click(".inv-nums input", { count: 3 });
await alice.page.type(".inv-nums input", "3");
await clickText(alice, "button", "3 Einladungen erstellen");
check(await until(async () => (await alice.page.$$(".ticket")).length === 3), "three invitations at once, the used one is no longer among them");
await shot(alice, "invitations");
await alice.page.setViewport({ width: 390, height: 844 });
await alice.page.evaluate(() => document.querySelector(".ticket").scrollIntoView());
await shot(alice, "invitations-phone");
check(await alice.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out on a phone");
await alice.page.setViewport({ width: 1280, height: 800 });
await alice.page.evaluate(() => { window.confirm = () => true; });
await clickText(alice, ".ticket button", "Widerrufen");
check(await until(async () => (await alice.page.$$(".ticket")).length === 2 && /Frühere Einladungen/.test(await text(alice))), "a revoked invitation moves to the earlier ones");
await alice.page.reload({ waitUntil: "networkidle0" });
await alice.page.waitForSelector(".ticket");
check(await alice.page.evaluate(() => document.querySelectorAll(".ticket").length === 2 && /Link kopieren/.test(document.body.innerText)), "after a reload the links are still there");
const eve = await user("eve");
await eve.page.goto(BASE + "/", { waitUntil: "networkidle0" });
await clickText(eve, "a", "Konto erstellen");
await eve.page.waitForSelector("#u");
await eve.page.type("#u", "eve");
await eve.page.click(".auth-card button.primary");
await eve.page.waitForSelector("#i");
await eve.page.type("#i", invite);
await eve.page.click(".auth-card button.primary");
await eve.page.waitForSelector(".auth-who");
await eve.page.click(".auth-card button.primary");
await sleep(1500);
check(/ungültig|schon benutzt/.test(await text(eve)), "used invite is rejected");
await eve.ctx.close();

// friends
await go(alice, "#/friends");
await go(bob, "#/friends");
await alice.page.type("input[placeholder='Benutzername']", "bobby");
await clickText(alice, "button", "Anfrage senden");
check(await until(async () => (await text(bob)).includes("Alice")), "bob sees the incoming request live");
await shot(bob, "friends-request");
await clickText(bob, "button", "^\\s*Annehmen\\s*$");
await go(alice, "#/chats");
check(await until(async () => (await text(alice)).includes("Bobby")), "alice sees bob as friend after accept");
const onlineRow = (u, name) => u.page.evaluate((n) => [...document.querySelectorAll(".row-item")].some((r) => r.textContent.includes(n) && /Online/.test(r.textContent)), name);
await go(alice, "#/friends");
check(await until(() => onlineRow(alice, "Bobby"), 6000) && await until(() => onlineRow(bob, "Alice"), 6000), "both show as online right after accepting, without a reconnect");
await go(alice, "#/chats");

// chat
const hrefOf = (u, name) => u.page.evaluate((n) => [...document.querySelectorAll("a.row-item")].find((a) => a.textContent.includes(n))?.getAttribute("href"), name);
const bobChat = await hrefOf(alice, "Bobby");
await go(alice, bobChat);
await go(bob, "#/chats");
const aliceChat = await hrefOf(bob, "Alice");
await go(bob, aliceChat);
const secret = "Treffen wir uns um 18 Uhr? Geheimwort: Kiwi-Koala";
await alice.page.type("textarea", secret);
await alice.page.keyboard.press("Enter");
check(await until(async () => (await text(bob)).includes(secret)), "bob received the decrypted message live");
await bob.page.type("textarea", "Ja, bis dann!");
await bob.page.keyboard.press("Enter");
check(await until(async () => (await text(alice)).includes("Ja, bis dann")), "alice received the reply");
const raw = await alice.page.evaluate(async (id) => (await fetch("/api/messages?conv=" + id.split("/")[2])).text(), bobChat);
check(!raw.includes("Kiwi") && raw.includes("blob"), "server response contains only ciphertext");
await shot(alice, "chat");
await clickText(alice, "button", "Sicherheitsnummer");
await shot(alice, "chat-safety");
const sa = await alice.page.$$eval(".safety span", (e) => e.map((x) => x.textContent).join(" "));
await alice.page.keyboard.press("Escape");
await clickText(bob, "button", "Sicherheitsnummer");
const sb = await bob.page.$$eval(".safety span", (e) => e.map((x) => x.textContent).join(" "));
await bob.page.keyboard.press("Escape");
check(sa.length === 71 && sa === sb, "safety numbers match on both sides: " + sa);

// group chat
await sleep(500);
await go(alice, "#/chats");
await (await alice.page.waitForSelector(".new-group")).click();
await alice.page.type("#gn", "Spieleabend");
await clickText(alice, "dialog button", "Bobby");
await clickText(alice, "dialog button", "Gruppe erstellen");
await alice.page.waitForSelector("textarea");
await sleep(700);
await alice.page.type("textarea", "Gruppe steht");
await alice.page.keyboard.press("Enter");
await go(bob, "#/chats");
check(await until(async () => (await text(bob)).includes("Spieleabend") && (await text(bob)).includes("Gruppe steht")), "bob sees the group and reads its message");
await go(bob, await hrefOf(bob, "Spieleabend"));
await bob.page.type("textarea", "Bin drin");
await bob.page.keyboard.press("Enter");
check(await until(async () => (await text(alice)).includes("Bin drin")), "alice reads the group reply live");
await shot(alice, "group-chat");

// call with video + screen share
await go(alice, bobChat);
await clickText(alice, "button", "Videoanruf");
check(await until(async () => /ruft per Video an/.test(await text(bob))), "bob sees incoming video call");
await shot(bob, "call-incoming");
await clickText(bob, ".call button", "Annehmen");
check(await until(async () => (await videos(alice, ".call video")).some((w) => w > 0)), "alice shows live video");
check(await until(async () => (await videos(bob, ".call video")).some((w) => w > 0)), "bob shows live video");
await shot(alice, "call-active");
await go(alice, "#/settings/calls");
await sleep(5000);
const figures = await alice.page.evaluate(() => [...document.querySelectorAll(".stats div")].map((d) => d.querySelector("dt").textContent + "=" + d.querySelector("dd").textContent).join("; "));
log("call figures:", figures);
check(/Codec=[A-Za-z0-9]/.test(figures) && /Auflösung=\d+/.test(figures) && /RTT=\d+ ms/.test(figures), "call statistics show RTT, resolution and codec");
await go(alice, bobChat);
try {
  await clickText(alice, ".call button", "Bildschirm teilen");
  const ok = await until(async () => /teilst deinen Bildschirm/.test(await text(alice)) && /teilt den Bildschirm/.test(await text(bob)), 8000);
  check(ok, "screen share banner on both sides");
  await shot(bob, "call-screenshare");
} catch (e) { log("screen share skipped:", e.message); }
await clickText(alice, ".call button", "Auflegen");
check(await until(async () => !(await bob.page.$(".call"))), "call ended on both sides");

// the race: call while the other side is not there yet
await bob.page.goto("about:blank");
await sleep(1500);
await clickText(alice, "button", "Sprachanruf");
await sleep(4000);
await bob.page.goto(BASE + "/#/home");
check(await until(async () => /ruft an/.test(await text(bob))), "a call started before the other page was open still arrives");
await clickText(bob, ".call button", "Annehmen");
check(await until(async () => /00:0/.test(await text(alice))), "that late call connects");
await clickText(alice, ".call button", "Auflegen");
await sleep(1500);

// party
await go(alice, "#/party");
await go(bob, "#/party");
check(await until(() => alice.page.click(".seat.free button").then(() => true, () => false)), "a free seat can be tapped once the page has faded in");
await clickText(alice, "dialog button", "Bobby");
await clickText(alice, "button", "An den Tisch setzen");
await clickText(alice, "button", "Mit Video starten");
check(await until(async () => /Party von Alice/.test(await text(bob))), "bob sees the party invitation");
await clickText(bob, "button", "Mit Video beitreten");
check(await until(async () => (await videos(alice, ".seat video")).filter((w) => w > 0).length >= 2), "alice sees both party pictures");
check(await until(async () => (await videos(bob, ".seat video")).filter((w) => w > 0).length >= 2), "bob sees both party pictures");
await shot(alice, "party");
check(await until(() => alice.page.evaluate(() => !!document.querySelector(".seat.talking"))), "a seat lights up when somebody speaks");
await go(alice, "#/home");
check(await until(() => alice.page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => a.srcObject && !a.paused))), "the party stays audible on another page");
check(await alice.page.evaluate(() => !!document.querySelector(".live-bar .live-back")), "and the live bar leads back");
await shot(alice, "live-bar");
await go(alice, "#/party");
await clickText(bob, "button", "Party verlassen");
check(await until(async () => /1 von 5/.test(await text(alice))), "alice sees bob leave");
await clickText(alice, "button", "Party verlassen");

// family
await go(alice, "#/family");
await clickText(alice, "button", "Beispieldaten");
await alice.page.waitForSelector(".kpis", { timeout: 20000 });
for (const tab of ["Spiele", "Alle Apps", "Wrapped", "Store", "Übersicht"]) {
  await clickText(alice, "[role=tab]", "^\\s*" + tab + "\\s*$");
  await sleep(200);
}
check(/Spielzeit/.test(await text(alice)), "family reports decrypt and show");
await shot(alice, "family");

// logout and passkey login
await go(alice, "#/settings");
await clickText(alice, "button", "Abmelden");
await sleep(800);
await alice.page.waitForSelector(".auth-card button.primary");
await clickText(alice, "button.primary", "Passkey");
await alice.page.waitForSelector(".dock", { timeout: 15000 }); await seenInfo(alice);
check(true, "alice logged back in with the passkey");

// ---- live connection figures and the hidden extras --------------------------------
await go(alice, "#/settings/calls");
check(await until(async () => /Latenz\s*\n?\s*\d+ ms/i.test(await text(alice)), 15000), "the connection panel shows a live latency");
check(/Gesendet\s*\n?\s*[1-9]/i.test(await text(alice)), "and counts the data sent");
await clickText(alice, ".toggle", "Kleine Anzeige");
check(await until(async () => !!(await alice.page.$(".hud"))), "the small indicator appears");
await go(alice, "#/home"); // the settings are a quiet page, nothing hidden happens there
for (const key of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) { await alice.page.evaluate(() => document.activeElement?.blur()); await alice.page.keyboard.press(key); }
await sleep(500);
await go(alice, "#/settings/appearance");
check(await until(async () => !!(await alice.page.$('.swatch[data-accent="prism"]')), 4000), "the key sequence unlocks the secret colour");
await go(alice, "#/settings/calls");
await clickText(alice, ".toggle", "Kleine Anzeige");

// ---- long-press on the logo, and the owner's page stays closed to others --------
await go(bob, "#/home");
const brand = await (await bob.page.$(".top-brand")).boundingBox();
await bob.page.mouse.move(brand.x + 20, brand.y + brand.height / 2);
await bob.page.mouse.down();
await sleep(1600);
check(await until(async () => !!(await bob.page.$(".burst")) || !!(await bob.page.evaluate(() => localStorage.getItem("accent") === "prism" || !!document.querySelector(".toast"))), 2000), "a long press on the logo does something");
await bob.page.mouse.up();
await go(bob, "#/admin");
check(await until(async () => bob.page.url().endsWith("#/profile")), "a member asking for the owner's page lands on the profile");
check(!(await bob.page.$(".admin-link")) && !/Einladung erstellen|Anfragen/.test(await text(bob)), "and sees nothing of it");
check(await bob.page.evaluate(async () => (await fetch("/api/admin")).status) === 403, "the server refuses the member too");
await go(alice, "#/admin");
await shot(alice, "admin");

// ---- waiting room: no code, the owner lets the person in ------------------------
await go(alice, "#/admin");
const carol = await user("carol");
await carol.page.goto(BASE + "/", { waitUntil: "networkidle0" });
await clickText(carol, "a", "Konto erstellen");
await carol.page.waitForSelector("#u");
await carol.page.type("#u", "carol");
await carol.page.click(".auth-card button.primary");
await carol.page.waitForSelector("#i");
// a code with the switch on (the default): carol still has to be accepted
await carol.page.type("#i", await alice.page.evaluate(async () => (await (await fetch("/api/admin/invites", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).code));
await carol.page.click(".auth-card button.primary");
await carol.page.waitForSelector(".auth-who");
await carol.page.click(".auth-card button.primary");
check(await until(async () => /Fast geschafft/.test(await text(carol))), "carol waits to be accepted");
check(await carol.page.evaluate(async () => (await fetch("/api/friends")).status) === 403, "the server keeps carol out");
await shot(carol, "waiting");
check(await until(async () => /Carol|carol/.test(await text(alice)) && !!(await alice.page.$(".request"))), "the owner sees the request live");
await shot(alice, "requests");
await clickText(alice, ".request button", "Annehmen");
check(await until(async () => !!(await carol.page.$(".dock"))), "carol gets in by herself after accept");

// ---- a second device of alice: approval from the first ---------------------------
const second = await user("alice-2");
const creds = await alice.cdp.send("WebAuthn.getCredentials", { authenticatorId: alice.authenticatorId });
for (const c of creds.credentials) await second.cdp.send("WebAuthn.addCredential", { authenticatorId: second.authenticatorId, credential: c });
await second.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
await second.page.waitForSelector(".auth-card button.primary");
await clickText(second, "button.primary", "Passkey");
check(await until(async () => /Neues Gerät bestätigen/.test(await text(second))), "a new device waits for approval");
await shot(second, "new-device");
// while that device waits, chatting still works and both sides see the same safety number
await go(alice, bobChat);
await go(bob, aliceChat);
// the question about the new device comes up on the page alice is on; closing it decides nothing
check(await until(async () => !!(await alice.page.$(".ask"))), "alice is asked about the new device right in the chat");
await alice.page.click('.sheet-wrap header button');
check(await until(async () => !(await alice.page.$(".sheet-wrap"))), "and can put it off");
await alice.page.type("textarea", "Trotz wartendem Geraet");
await alice.page.keyboard.press("Enter");
check(await until(async () => (await text(bob)).includes("Trotz wartendem Geraet")), "messages still go out while a device waits");
const numberOf = async (u) => { await clickText(u, "button", "Sicherheitsnummer"); const n = await u.page.$$eval(".safety span", (x) => x.map((s) => s.textContent).join(" ")); await u.page.keyboard.press("Escape"); return n; };
const [n1, n2] = [await numberOf(alice), await numberOf(bob)];
check(n1.length === 71 && n1 === n2, "safety numbers agree while a device waits");
await go(alice, "#/settings/devices");
check(await until(async () => /Bestätigen/.test(await text(alice))), "the trusted device is asked");
await clickText(alice, ".row-item button", "^Bestätigen$");
check(await until(async () => !!(await second.page.$(".dock"))), "the second device gets in after approval");

// ---- recovery code: a third device with no help from the others --------------------
await go(alice, "#/settings/devices");
await clickText(alice, "button", "Code erstellen");
await alice.page.waitForSelector(".code-row code");
const recoveryCode = await alice.page.$eval(".code-row code", (x) => x.textContent.trim());
const third = await user("alice-3");
const more = await second.cdp.send("WebAuthn.getCredentials", { authenticatorId: second.authenticatorId }); // newest signature counter
for (const c of more.credentials) await third.cdp.send("WebAuthn.addCredential", { authenticatorId: third.authenticatorId, credential: c });
await third.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
await third.page.waitForSelector(".auth-card button.primary");
await clickText(third, "button.primary", "Passkey");
check(await until(async () => /Neues Gerät bestätigen/.test(await text(third))), "the third device waits too");
await third.page.type(".auth-card input", "AAAA-AAAA-AAAA-AAAA-AAAA-AAAA");
await clickText(third, "button", "Wiederherstellen");
await sleep(1200);
check(!(await third.page.$(".dock")), "a wrong recovery code does not let it in");
await third.page.$eval(".auth-card input", (x) => { x.value = ""; x.dispatchEvent(new Event("input", { bubbles: true })); });
await third.page.type(".auth-card input", recoveryCode);
await clickText(third, "button", "Wiederherstellen");
check(await until(async () => !!(await third.page.$(".dock"))), "the right recovery code restores the device");
await go(third, bobChat);
check(await until(async () => (await text(third)).includes("Kiwi-Koala")), "and it can read the earlier messages again");

// ---- the owner removes a member ----------------------------------------------------
alice.page.on("dialog", (d) => d.accept());
await go(alice, "#/admin");
check(await until(() => alice.page.evaluate(() => { const b = [...document.querySelectorAll(".member")].find((m) => m.textContent.includes("@carol"))?.querySelector(".danger"); b?.click(); return !!b; })), "the member list shows carol");
check(await until(async () => !(await text(alice)).includes("@carol")), "carol is removed from the list");
await carol.page.reload({ waitUntil: "networkidle0" });
check(await until(async () => !(await carol.page.$(".dock"))), "and is signed out");

// ---- the desktop app links with a short code -------------------------------------
const api = async (path, body, token) => {
  const r = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const appPub = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const link = (await api("/api/app/device/start", { devicePub: appPub, label: "Obsydyn PC" })).json;
await go(alice, "#/link/" + link.userCode);
check(await until(async () => /Obsydyn PC/.test(await text(alice))), "the website shows which app asks");
await shot(alice, "link-app");
await clickText(alice, "button", "^Verbinden$");
await sleep(600);
const tok = (await api("/api/app/device/token", { deviceCode: link.deviceCode })).json;
check(tok.status === "ok" && !!tok.token, "the app collects its token");
const friends = await api("/api/friends", null, tok.token);
check(friends.status === 200 && friends.json.friends.some((f) => f.username === "bobby"), "the app sees the friends with its token");

// the app signs out: its device disappears from the open settings page by itself
await go(alice, "#/settings/devices");
check(await until(async () => (await text(alice)).includes("Obsydyn PC")), "the app device is listed");
await fetch(BASE + "/api/auth/logout", { method: "POST", headers: { authorization: "Bearer " + tok.token, "content-type": "application/json" }, body: "{}" });
check(await until(async () => !(await text(alice)).includes("Obsydyn PC"), 6000), "and disappears live when the app signs out");

// ---- web push: subscribe (the browser's push service is stood in for) and the service worker ----
await alice.ctx.overridePermissions(BASE, ["notifications"]);
await alice.page.evaluate(() => {
  localStorage.removeItem("notify");
  PushManager.prototype.getSubscription = async () => null;
  PushManager.prototype.subscribe = async () => ({ endpoint: "https://e2e.invalid.push.apple.com/test", unsubscribe: async () => true });
});
await go(alice, "#/home"); // the settings page reads the permission when it opens
await go(alice, "#/settings/notifications");
const subscribed = alice.page.waitForResponse((x) => x.url().endsWith("/api/push/subscribe") && x.request().method() === "POST", { timeout: 15000 }).then((x) => x.status()).catch(() => 0);
await clickText(alice, "button", "Benachrichtigungen einschalten");
check((await subscribed) === 200, "turning notifications on registers the push subscription");
// what the service worker shows is checked by scripts/push-check.mjs (push does not exist in private contexts)

await browser.close();
console.log(fails.length ? "FAILURES:\n" + fails.join("\n") : "ALL CHECKS PASSED");
process.exit(fails.length ? 1 : 0);
