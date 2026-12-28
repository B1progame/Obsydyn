// Abuse test against your own server on this computer. It starts a throwaway server with its own empty
// database, seeds a few people into it and attacks it. It refuses to run against anything but localhost.
//   node scripts/security-check.mjs            (build the website first: cd web && npm run build)
import { execSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://127.0.0.1:8793";
const url = new URL(BASE);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
  console.error("Refused: this test only runs against localhost. For a live site use scripts/check-live.mjs.");
  process.exit(2);
}
const root = join(import.meta.dirname, "..");
const worker = join(root, "worker");
const state = mkdtempSync(join(tmpdir(), "obsydyn-sec-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(24).toString("base64url");
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });

// ---- seed: admin and bob are friends, carol is a stranger, plus a waiting and a blocked person
const now = Date.now(), far = now + 3600_000;
const people = { admin: {}, bob: {}, carol: {}, wait: {}, blk: {}, kid: {} };
let sql = "";
for (const [name, p] of Object.entries(people)) {
  Object.assign(p, { id: "user_" + name + "_0", device: "device_" + name, token: token() });
  sql += `INSERT INTO users (id, username, display_name, is_admin, blocked, created_at, status) VALUES ('${p.id}', '${name}', '${name}', ${name === "admin" ? 1 : 0}, ${name === "blk" ? 1 : 0}, ${now}, '${name === "wait" ? "waiting" : "approved"}');\n`;
  sql += `INSERT INTO devices (id, user_id, pub, label, created_at) VALUES ('${p.device}', '${p.id}', '${token()}', 't', ${now});\n`;
  sql += `INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES ('${sha(p.token)}', '${p.id}', '${p.device}', ${now}, ${far});\n`;
}
const expired = token(), appToken = token();
sql += `INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES ('${sha(expired)}', 'user_admin_0', 'device_admin', 1, 2);\n`;
sql += `INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES ('${sha(appToken)}', 'user_bob_0', 'device_bob', ${now}, ${far}, 'app');\n`;
sql += `INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES ('user_admin_0', 'user_bob_0', 'user_admin_0', 'accepted', ${now});\n`;
sql += `INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES ('m1', 'm1', 'user_bob_0', 'user_bob_0', 'device_bob', 'device_admin', 'SECRETBLOB', ${now});\n`;
sql += `INSERT INTO chat_groups (id, name, owner, created_at) VALUES ('group_0001', 'private', 'user_admin_0', ${now});\n`;
sql += `INSERT INTO group_members (group_id, user_id) VALUES ('group_0001', 'user_admin_0'), ('group_0001', 'user_bob_0');\n`;
sql += `INSERT INTO parties (id, host, created_at) VALUES ('party_0001', 'user_admin_0', ${now});\n`;
sql += `INSERT INTO party_members (party_id, user_id) VALUES ('party_0001', 'user_admin_0'), ('party_0001', 'user_bob_0');\n`;
sql += `INSERT INTO children (id, parent_user, nickname, app_pub, token_hash, created_at) VALUES ('child_0001', 'user_admin_0', 'Kim', 'x', '${sha(token())}', ${now});\n`;
sql += `INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES ('m2', 'message_0002', 'user_bob_0', 'user_bob_0', 'device_bob', 'device_admin', 'KEEPBLOB', ${now});\n`;
// an account its parents have locked
sql += `INSERT INTO managed (user_id, secret_hash, pc, created_at, locked, locked_at, until_at) VALUES ('user_kid_0', '${sha(token())}', 'PC', ${now}, 1, ${now - 3600_000}, 0);\n`;
writeFileSync(join(state, "seed.sql"), sql);

const wrangler = (args) => execSync("npx wrangler " + args, { cwd: worker, stdio: "pipe" });
wrangler(`d1 migrations apply obsydyn-online --local --persist-to "${state}"`);
wrangler(`d1 execute obsydyn-online --local --persist-to "${state}" --file "${join(state, "seed.sql")}"`);
const server = spawn(`npx wrangler dev --local --persist-to "${state}" --port ${url.port} --ip 127.0.0.1 --var ORIGINS:${url.origin} --var RP_ID:localhost`, { cwd: worker, shell: true, stdio: "ignore" });
const stop = () => {
  try { process.platform === "win32" ? execSync(`taskkill /pid ${server.pid} /t /f`, { stdio: "ignore" }) : server.kill(); } catch { /* gone */ }
};
process.on("exit", stop);

async function api(method, path, { as, bearer, body, raw, origin = url.origin, headers = {} } = {}) {
  const h = { ...headers };
  if (origin) h.origin = origin;
  if (as) h.cookie = "sid=" + (people[as]?.token ?? as);
  if (bearer) h.authorization = "Bearer " + bearer;
  const send = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  if (send !== undefined) h["content-type"] = "application/json";
  const r = await fetch(BASE + path, { method, headers: h, body: send });
  const text = await r.text();
  if (r.status >= 500 && r.status !== 503) check(`no crash: ${method} ${path}`, false, `${r.status} ${text.slice(0, 80)}`);
  if (/\bat .+:\d+:\d+|SQLITE|D1_ERROR|node_modules/.test(text) && path.startsWith("/api/")) check(`no internals: ${method} ${path}`, false, text.slice(0, 80));
  let json = {};
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, headers: r.headers };
}

for (let i = 0; ; i++) {
  try { if ((await fetch(BASE + "/api/health")).ok) break; } catch { /* starting */ }
  if (i > 90) { console.error("The test server did not start."); process.exit(2); }
  await sleep(1000);
}

// ---- every protected route, for every kind of caller
const MEMBER = [
  ["GET", "/api/me"], ["PATCH", "/api/me"], ["PUT", "/api/me/avatar"], ["DELETE", "/api/me/avatar"], ["GET", "/api/avatars"], ["GET", "/api/avatar/user_bob_0"], ["DELETE", "/api/me"], ["GET", "/api/backup"], ["PUT", "/api/backup"],
  ["POST", "/api/devices/adopt"], ["POST", "/api/devices/reset"], ["POST", "/api/devices/approve"], ["POST", "/api/devices/link"], ["GET", "/api/devices/link/AAAA-BBBB"], ["DELETE", "/api/devices/device_admin"],
  ["DELETE", "/api/identities/firebase"], ["POST", "/api/passkeys/options"], ["POST", "/api/passkeys/verify"], ["GET", "/api/ice"], ["GET", "/api/push/key"], ["GET", "/api/push/kind"], ["POST", "/api/push/subscribe"], ["DELETE", "/api/push/subscribe"],
  ["GET", "/api/friends"], ["POST", "/api/friends/request"], ["POST", "/api/friends/respond"], ["DELETE", "/api/friends/user_bob_0"],
  ["POST", "/api/messages"], ["GET", "/api/messages?conv=user_bob_0"], ["GET", "/api/inbox"], ["DELETE", "/api/messages?conv=user_bob_0"], ["POST", "/api/signal"],
  ["POST", "/api/p2p"], ["DELETE", "/api/message?id=message_0002"],
  ["GET", "/api/groups"], ["POST", "/api/groups"], ["GET", "/api/party"], ["POST", "/api/party"], ["POST", "/api/party/party_0001/join"], ["GET", "/api/ws"],
  ["GET", "/api/parent/children"], ["POST", "/api/parent/link"], ["DELETE", "/api/parent/children/child_0001"], ["GET", "/api/parent/reports?child=child_0001"],
];
const ADMIN = [["GET", "/api/admin"], ["POST", "/api/admin/invites"], ["DELETE", "/api/admin/invites/abc"], ["POST", "/api/admin/requests/user_wait_0"], ["POST", "/api/admin/block/user_bob_0"], ["DELETE", "/api/admin/users/user_bob_0"]];
const opts = (m, extra) => ({ ...(m === "GET" ? {} : { body: {} }), ...extra });
const expectAll = async (label, routes, extra, statuses, error) => {
  const bad = [];
  for (const [m, p] of routes) {
    const r = await api(m, p, opts(m, extra));
    if (!statuses.includes(r.status) || (error && r.json.error !== error)) bad.push(`${m} ${p} -> ${r.status} ${r.json.error ?? ""}`);
  }
  check(label, !bad.length, bad.join("; "));
};
await expectAll("no session: every route closed", [...MEMBER, ...ADMIN], {}, [401]);
await expectAll("forged session cookie: every route closed", [...MEMBER, ...ADMIN], { as: token() }, [401]);
await expectAll("expired session: every route closed", [...MEMBER, ...ADMIN], { as: expired }, [401]);
await expectAll("forged bearer token: every route closed", [...MEMBER, ...ADMIN], { bearer: token(), origin: "" }, [401]);
const waitingAllowed = ["GET /api/me", "DELETE /api/me"];
await expectAll("waiting person: locked out", [...MEMBER, ...ADMIN].filter(([m, p]) => !waitingAllowed.includes(`${m} ${p}`)), { as: "wait" }, [403], "waiting");
await expectAll("blocked person: locked out", [...MEMBER, ...ADMIN], { as: "blk" }, [403], "blocked");
await expectAll("normal member: no admin routes", ADMIN, { as: "carol" }, [403]);
await expectAll("app token of a member: no admin routes", ADMIN, { bearer: appToken, origin: "" }, [403]);
check("admin can reach the admin list", (await api("GET", "/api/admin", { as: "admin" })).status === 200);

// ---- a stranger reaching for other people's things by id
const carol = { as: "carol" };
check("stranger cannot read a conversation", !(await api("GET", "/api/messages?conv=user_bob_0", carol)).text.includes("SECRETBLOB"));
check("stranger's inbox is empty", !(await api("GET", "/api/inbox", carol)).text.includes("SECRETBLOB"));
const sent = await api("POST", "/api/messages", { ...carol, body: { to: "user_bob_0", copies: [{ device: "device_bob", blob: "A".repeat(80) }] } });
check("stranger cannot send a message", sent.status === 403, sent.json.error);
await api("DELETE", "/api/messages?conv=user_bob_0", carol);
await api("DELETE", "/api/devices/device_admin", carol);
await api("DELETE", "/api/parent/children/child_0001", carol);
await api("DELETE", "/api/friends/user_bob_0", carol);
check("stranger's deletes changed nothing", (await api("GET", "/api/messages?conv=user_bob_0", { as: "admin" })).text.includes("SECRETBLOB") && (await api("GET", "/api/parent/children", { as: "admin" })).text.includes("child_0001") && (await api("GET", "/api/friends", { as: "admin" })).text.includes("user_bob_0"));
check("stranger sees no foreign group or party", !(await api("GET", "/api/groups", carol)).text.includes("group_0001") && !(await api("GET", "/api/party", carol)).text.includes('"party_0001"'));
const join1 = await api("POST", "/api/party/party_0001/join", { ...carol, body: {} });
check("stranger cannot join a party", join1.status >= 400, String(join1.status));
const post = await api("POST", "/api/messages", { ...carol, body: { to: "group_0001", copies: [{ device: "device_bob", blob: "A".repeat(80) }] } });
check("stranger cannot post into a group", post.status >= 400, String(post.status));
check("stranger cannot read a child's reports", (await api("GET", "/api/parent/reports?child=child_0001", carol)).status >= 400 || !(await api("GET", "/api/parent/reports?child=child_0001", carol)).text.includes('"blob"'));

// ---- removing one message and the set-up of direct connections
const stillThere = async () => (await api("GET", "/api/messages?conv=user_bob_0", { as: "admin" })).text.includes("KEEPBLOB");
await api("DELETE", "/api/message?id=message_0002&all=1", carol);
await api("DELETE", "/api/message?id=message_0002", carol);
await api("DELETE", "/api/message?id=message_0002&all=1", { as: "admin" }); // received, not written: not theirs to take back
check("nobody but its writer can remove a message for everyone", await stillThere());
for (const id of ["", "x", "' OR 1=1--", "a".repeat(200)]) {
  const r = await api("DELETE", "/api/message?all=1&id=" + encodeURIComponent(id), { as: "bob" });
  check("refused: odd message id " + JSON.stringify(id.slice(0, 12)), r.status === 400, String(r.status));
}
await api("DELETE", "/api/message?id=message_0002", { as: "admin" });
check("one's own copy of a message can be removed", !(await stillThere()));
const offer = { device: "device_admin", blob: "A".repeat(80) };
const p2p = (as, body) => api("POST", "/api/p2p", { as, body });
check("friends can set up a direct connection", (await p2p("bob", offer)).status === 200);
check("a stranger cannot", (await p2p("carol", offer)).status === 403);
check("nor by naming a group they are not in", (await p2p("carol", { ...offer, group: "group_0001" })).status === 403);
check("an oversized set-up is refused", [400, 413].includes((await p2p("bob", { ...offer, blob: "A".repeat(50_000) })).status) && (await api("POST", "/api/p2p", { as: "bob", raw: `{"blob":"${"A".repeat(200_000)}"}` })).status === 413);
const locked = [await p2p("kid", offer), await api("DELETE", "/api/message?id=message_0002", { as: "kid" })];
check("a locked account can neither connect nor delete", locked.every((r) => r.status === 403), locked.map((r) => r.status + " " + r.json.error).join(", "));
const foreign = await api("POST", "/api/p2p", { as: "bob", body: offer, origin: "https://evil.example" });
check("foreign origin refused: POST /api/p2p", foreign.status === 403);
let p2pLimited = 0, delLimited = 0;
for (let i = 0; i < 260; i++) if ((await p2p("admin", { device: "device_bob", blob: "A".repeat(80) })).status === 429) p2pLimited++;
for (let i = 0; i < 140; i++) if ((await api("DELETE", "/api/message?id=message_0009", { as: "carol" })).status === 429) delLimited++;
check("setting up connections is rate limited", p2pLimited > 0, `${p2pLimited} of 260 refused`);
check("removing messages is rate limited", delLimited > 0, `${delLimited} of 140 refused`);

// ---- tokens from outside: only Google's signature counts (expired and wrong-project tokens with a valid
// signature are covered by worker/test/access.test.ts, which has its own test key)
const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const t = Math.floor(now / 1000);
const claims = { aud: "x", iss: "https://securetoken.google.com/x", sub: "1", iat: t, auth_time: t, exp: t + 600, email: "a@example.com", email_verified: true, firebase: { sign_in_provider: "google.com" } };
let forgedOk = true;
for (const idToken of [part({ alg: "none" }) + "." + part(claims) + ".", part({ alg: "RS256", kid: "nope" }) + "." + part(claims) + "." + token(), part({ alg: "HS256" }) + "." + part(claims) + "." + token(), "a.b.c", "x".repeat(9000)]) {
  const r = await api("POST", "/api/auth/firebase", { body: { idToken } });
  if (r.status < 400 || r.headers.get("set-cookie")) forgedOk = false;
}
check("forged sign-in tokens are refused", forgedOk);

// ---- cross-origin requests
for (const [m, p] of [["POST", "/api/friends/request"], ["POST", "/api/admin/invites"], ["DELETE", "/api/me"]]) {
  const r = await api(m, p, { as: "admin", body: {}, origin: "https://evil.example" });
  check(`foreign origin refused: ${m} ${p}`, r.status === 403 && r.json.error === "bad_origin");
}
check("no CORS permission is ever sent", !(await api("OPTIONS", "/api/me", { origin: "https://evil.example" })).headers.get("access-control-allow-origin"));
const socket = (headers) => new Promise((done) => {
  const ws = new WebSocket(BASE.replace("http", "ws") + "/api/ws", { headers });
  const timer = setTimeout(() => done(false), 5000);
  ws.onopen = () => { clearTimeout(timer); done(ws); };
  ws.onerror = () => { clearTimeout(timer); done(false); };
});
check("WebSocket from a foreign site refused", !(await socket({ origin: "https://evil.example", cookie: "sid=" + people.admin.token })));
check("WebSocket without session refused", !(await socket({ origin: url.origin })));
const ws = await socket({ origin: url.origin, cookie: "sid=" + people.carol.token });
check("WebSocket with session works", ws);
if (ws) {
  for (const msg of ["x".repeat(900_000), "{not json", JSON.stringify({ type: "msg", toDevice: "device_admin", blob: "x" })]) ws.send(msg);
  await sleep(800);
  ws.close();
  check("server survives junk over the WebSocket", (await api("GET", "/api/health")).status === 200);
}

// ---- the server only ever calls the browsers' push services
const inner = await api("POST", "/api/push/subscribe", { as: "carol", body: { endpoint: "https://127.0.0.1:8793/api/health" } });
check("push address pointing elsewhere refused", inner.status === 400 && inner.json.error === "bad_endpoint", String(inner.status));
await api("POST", "/api/push/subscribe", { as: "admin", body: { endpoint: "https://fcm.googleapis.com/fcm/send/mine" } });
await api("DELETE", "/api/push/subscribe", { as: "carol", body: { endpoint: "https://fcm.googleapis.com/fcm/send/mine" } });
check("stranger cannot steer another's subscription", (await api("GET", "/api/push/kind", { as: "carol" })).json.kind === "");

// ---- oversized and malformed bodies
for (const [label, raw, want] of [["200 KB body", `{"displayName":"${"x".repeat(200_000)}"}`, [413]], ["broken JSON", "{oops", [400]], ["a list instead of an object", "[1,2]", [400]], ["wrong types", '{"displayName":{"a":1}}', [400]]]) {
  const r = await api("PATCH", "/api/me", { as: "admin", raw });
  check(`refused: ${label}`, want.includes(r.status), `${r.status} ${r.json.error ?? ""}`);
}

// ---- stored HTML: kept as plain text, served as JSON, and never put into the page as HTML
const evil = "<img src=x onerror=alert(1)>";
await api("PATCH", "/api/me", { as: "bob", body: { displayName: evil } });
const list = await api("GET", "/api/friends", { as: "admin" });
check("names come back as JSON data with nosniff", /application\/json/.test(list.headers.get("content-type")) && list.headers.get("x-content-type-options") === "nosniff");
const sources = [];
const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) e.isDirectory() ? walk(join(dir, e.name)) : /\.(svelte|ts)$/.test(e.name) && !/\.test\.ts$/.test(e.name) && sources.push(join(dir, e.name)); };
walk(join(root, "web", "src"));
const unsafe = sources.filter((f) => /\{@html|innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function/.test(readFileSync(f, "utf8")));
check("website never renders text as HTML", !unsafe.length, unsafe.join(", "));
const page = await api("GET", "/");
check("page forbids inline and foreign scripts", /script-src 'self' https:\/\/apis\.google\.com 'wasm-unsafe-eval';/.test(page.headers.get("content-security-policy") ?? ""));
check("search engines are turned away", /noindex/.test(page.headers.get("x-robots-tag") ?? "") && /Disallow: \//.test((await api("GET", "/robots.txt")).text));

// ---- link codes work once
const pub = randomBytes(32).toString("base64url");
const start = await api("POST", "/api/app/device/start", { origin: "", body: { devicePub: pub, label: "t" } });
await api("POST", "/api/devices/link", { as: "admin", body: { code: start.json.userCode, approve: true } });
const first = await api("POST", "/api/app/device/token", { origin: "", body: { deviceCode: start.json.deviceCode } });
const again = await api("POST", "/api/app/device/token", { origin: "", body: { deviceCode: start.json.deviceCode } });
check("a link code gives exactly one token", first.json.token && !again.json.token, `${first.status}/${again.status}`);
const reconfirm = await api("POST", "/api/devices/link", { as: "carol", body: { code: start.json.userCode, approve: true } });
check("a used link code cannot be confirmed again", reconfirm.status === 404, String(reconfirm.status));

// ---- guessing codes runs into the limit (last, it blocks this address for an hour)
let limited = 0;
for (let i = 0; i < 40; i++) if ((await api("POST", "/api/auth/register/options", { body: { username: "mallory", invite: "guess" + i } })).status === 429) limited++;
check("guessing invite codes is rate limited", limited > 0, `${limited} of 40 refused`);
check("no account without a code", (await api("GET", "/api/admin", { as: "admin" })).json.users.every((u) => u.username !== "mallory"));

stop();
try { await sleep(1500); rmSync(state, { recursive: true, force: true }); } catch { /* still locked */ }
for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}${!r.ok && r.detail ? "  " + r.detail : ""}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
