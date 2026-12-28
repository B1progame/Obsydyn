// What somebody typed or pasted: the address of an Obsydyn server, or an invitation / sign-in link to it.
// Shared by both shells (Windows: this page; Linux: the Electron main process). Tests: address.test.mjs

const bad = (why) => ({ error: why });
const local = (host) => host === "localhost" || host === "127.0.0.1";

/** First setup: any https server. Returns {origin, url} or {error}. `allowLocal` is for tests only. */
export function parseAddress(text, { allowLocal = false } = {}) {
  const t = String(text ?? "").trim();
  if (!t || t.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(t)) return bad("invalid");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(t)?.[1]?.toLowerCase();
  // "example.org:8443" looks like a scheme but is a host with a port
  const hasScheme = scheme && !/^[^/]*:\d+(\/|$)/.test(t);
  if (hasScheme && scheme !== "https" && scheme !== "http") return bad("https");
  let u;
  // (Node 22 refuses a made-up "xn--" name outright, newer versions parse it: the answer is the same)
  try { u = new URL(hasScheme ? t : "https://" + t); } catch { return bad(/(^|[/.])xn--/i.test(t) ? "lookalike" : "invalid"); }
  if (u.protocol !== "https:" && !(allowLocal && u.protocol === "http:" && local(u.hostname))) return bad("https");
  // https://real.example@evil.example/ shows one name and opens another
  const authority = (hasScheme ? t.slice(t.indexOf(":") + 1) : t).replace(/^\/+/, "").split(/[/?#]/)[0];
  if (u.username || u.password || authority.includes("@")) return bad("user");
  // letters from other alphabets that look like ours
  if (/[^\x21-\x7e]/.test(authority) || authority.includes("%") || u.hostname.split(".").some((p) => p.startsWith("xn--"))) return bad("lookalike");
  if (!(allowLocal && local(u.hostname)) && (!u.hostname.includes(".") || u.hostname.endsWith("."))) return bad("invalid");
  return { origin: u.origin, url: u.href };
}

/** A link pasted later ("Open a link"): only the saved server, or the sign-in mail's Firebase step that leads back to it. */
export function parseLink(text, origin, opts) {
  const p = parseAddress(text, opts);
  if (p.error) return p;
  if (p.origin === origin) return { url: p.url, mail: false };
  const u = new URL(p.url);
  if (/^[a-z0-9-]+\.firebaseapp\.com$/.test(u.host) && u.pathname.startsWith("/__/auth/")) return { url: p.url, mail: true };
  return bad("other");
}
