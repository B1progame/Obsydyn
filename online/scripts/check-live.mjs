// Read-only check of your own live site. It signs in to nothing and creates nothing (the attempts without a
// code are refused and only count towards the rate limit). The address is not saved anywhere.
//   node scripts/check-live.mjs https://your-site.example
import { connect } from "node:tls";

const arg = process.argv[2];
if (!arg) { console.error("Usage: node scripts/check-live.mjs https://your-site.example"); process.exit(2); }
const site = new URL(arg);
const local = ["localhost", "127.0.0.1"].includes(site.hostname);
if (site.protocol !== "https:" && !local) { console.error("Give the https:// address."); process.exit(2); }
const base = site.origin;
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  (" + detail + ")" : ""}`); };
const get = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });
const post = (path, body) => get(path, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });

if (!local) {
  await new Promise((done) => {
    const s = connect({ host: site.hostname, port: Number(site.port || 443), servername: site.hostname }, () => {
      const cert = s.getPeerCertificate();
      check("certificate is valid", s.authorized, "until " + cert.valid_to);
      check("TLS 1.2 or newer", /TLSv1\.[23]/.test(s.getProtocol()), s.getProtocol());
      s.end(); done();
    });
    s.on("error", (e) => { check("TLS connection", false, e.message); done(); });
  });
  const plain = await fetch("http://" + site.host + "/", { redirect: "manual" }).catch(() => null);
  // browsers open every .dev address over https only (the whole ending is preloaded), so there the page itself may answer
  const preloaded = site.hostname.endsWith(".dev");
  check("plain http does not serve the site", !plain || preloaded || (plain.status >= 300 && plain.status < 400), preloaded ? "browsers force https for .dev" : plain ? String(plain.status) : "closed");
  const api = await fetch("http://" + site.host + "/api/health", { redirect: "manual" }).catch(() => null);
  check("server refuses unencrypted requests", !api || (api.status >= 300 && api.status < 500), api ? String(api.status) : "closed");
}

for (const path of ["/", "/api/health"]) {
  const h = (await get(path)).headers;
  check(`${path}: security headers`, /default-src 'self'/.test(h.get("content-security-policy") ?? "") && h.get("x-content-type-options") === "nosniff" && h.get("x-frame-options") === "DENY" && h.get("referrer-policy") === "no-referrer" && /max-age/.test(h.get("strict-transport-security") ?? ""));
  check(`${path}: hidden from search engines`, /noindex/.test(h.get("x-robots-tag") ?? ""));
}
check("robots.txt forbids crawling", /Disallow: \/\s*$/m.test(await (await get("/robots.txt")).text()));

for (const path of ["/api/me", "/api/friends", "/api/inbox", "/api/admin", "/api/groups", "/api/party", "/api/parent/children", "/api/backup", "/api/ws"]) {
  const r = await get(path, { headers: { origin: base } });
  check(`closed without sign-in: ${path}`, r.status === 401, String(r.status));
}
for (const [label, invite] of [["no code", ""], ...(local ? [] : [["the local development code", "dev-bootstrap-invite"]])]) {
  const r = await post("/api/auth/register/options", { username: "livecheck", invite });
  const j = await r.json().catch(() => ({}));
  check(`no registration with ${label}`, r.status === 403 || r.status === 429, `${r.status} ${j.error ?? ""}`);
}
const evil = await get("/api/auth/login/options", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
check("requests from other websites refused", evil.status === 403 && !evil.headers.get("access-control-allow-origin"), String(evil.status));
const cookie = (await post("/api/auth/logout", {})).headers.get("set-cookie") ?? "";
check("session cookie is HttpOnly, SameSite=Strict and Secure", /HttpOnly/i.test(cookie) && /SameSite=Strict/i.test(cookie) && (local || /Secure/i.test(cookie)));
const missing = await (await get("/api/does-not-exist")).text();
check("errors show no internals", !/at .+:\d+|SQLITE|D1_ERROR|node_modules/.test(missing), missing.slice(0, 40));

console.log(failed ? `\n${failed} checks failed` : "\nAll checks passed. This shows the doors tested here are shut, not that the site has no flaws.");
process.exit(failed ? 1 : 0);
