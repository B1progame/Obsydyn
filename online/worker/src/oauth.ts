// Sign in with Google, Microsoft, GitHub or an e-mail link (Firebase Authentication proves who it is),
// or with Discord (our own authorization code + PKCE flow; Firebase has no Discord). Either way the
// provider only proves an identity: the account, its approval and all data live here. No passwords.
import { Env, HttpError, Session } from "./env";
import { isOwnerEmail } from "./owner";
import { createUser, newSession, publicUser, origins } from "./auth";
import { upsertDevice } from "./devices";
import { b64url, cleanText, clientIp, json, now, randomId, rateLimit, readJson, sha256Hex, unb64url, validPub } from "./util";

export type Http = typeof fetch;
const FLOW_TTL = 10 * 60 * 1000;
const GOOGLE_KEYS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export function firebaseConfig(env: Env) {
  const { FIREBASE_API_KEY: apiKey, FIREBASE_AUTH_DOMAIN: authDomain, FIREBASE_PROJECT_ID: projectId, FIREBASE_APP_ID: appId } = env;
  return apiKey && authDomain && projectId && appId ? { apiKey, authDomain, projectId, appId } : null;
}
const discordOn = (env: Env) => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);

export function providers(env: Env): Response {
  // only what is really switched on gets a button, so none ends in "operation not allowed"
  const config = firebaseConfig(env);
  const on = (env.FIREBASE_PROVIDERS ?? "google,email").split(",").map((x) => x.trim().toLowerCase());
  return json({ firebase: config && { ...config, providers: ["google", "microsoft", "github", "email"].filter((x) => on.includes(x)) }, discord: discordOn(env) });
}

interface Who { provider: "firebase" | "discord"; subject: string; email: string; name: string; via: string }

let keyCache: { at: number; http: Http; keys: any[] } | null = null;

async function googleKey(kid: string, http: Http): Promise<any> {
  if (!keyCache || keyCache.http !== http || now() - keyCache.at > 3600_000 || !keyCache.keys.some((k) => k.kid === kid)) {
    const r = await http(GOOGLE_KEYS);
    if (!r.ok) throw new HttpError(502, "provider_error");
    keyCache = { at: now(), http, keys: ((await r.json()) as any).keys ?? [] };
  }
  return keyCache.keys.find((k) => k.kid === kid);
}

/** A Firebase ID token is an RS256 JWT signed by Google. Everything is checked here; the browser is not trusted. */
export async function verifyFirebaseToken(token: string, projectId: string, http: Http): Promise<Who> {
  const bad = () => new HttpError(401, "provider_error");
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 8000) throw bad();
  let head: any, c: any;
  try {
    head = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
    c = JSON.parse(new TextDecoder().decode(unb64url(parts[1])));
  } catch { throw bad(); }
  if (head.alg !== "RS256" || typeof head.kid !== "string") throw bad();
  const jwk = await googleKey(head.kid, http);
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64url(parts[2]) as BufferSource, signed))) throw bad();
  const t = now() / 1000;
  if (c.aud !== projectId || c.iss !== `https://securetoken.google.com/${projectId}`) throw bad();
  if (!(c.exp > t) || !(c.iat <= t + 300) || !(c.auth_time <= t + 300) || typeof c.sub !== "string" || !c.sub || c.sub.length > 128) throw bad();
  if (!c.email || c.email_verified !== true) throw new HttpError(403, "email_unverified");
  const via = String(c.firebase?.sign_in_provider ?? "firebase");
  return { provider: "firebase", subject: c.sub, email: String(c.email), name: String(c.name ?? ""), via: via === "password" ? "emailLink" : via };
}

const TOOLKIT = "https://identitytoolkit.googleapis.com/v1/accounts:";
async function toolkit(http: Http, config: { apiKey: string; authDomain: string }, what: string, body: unknown): Promise<any> {
  const r = await http(TOOLKIT + what + "?key=" + encodeURIComponent(config.apiKey), {
    method: "POST", headers: { "content-type": "application/json", referer: `https://${config.authDomain}/` }, body: JSON.stringify(body),
  });
  return r.ok ? r.json() : null;
}

/** Firebase marks e-mail link and password sign-ins alike, and anyone can give a strange address a password
 *  before its owner ever arrives. So a mail link only counts when this server redeemed the code from the
 *  mailbox itself, and it gets its own identity that no password token can reach. */
async function redeemMailLink(input: any, config: { apiKey: string; authDomain: string; projectId: string }, http: Http): Promise<Who> {
  const email = String(input?.email ?? "").trim(), oobCode = String(input?.oobCode ?? "");
  if (!email || email.length > 200 || !oobCode || oobCode.length > 500) throw new HttpError(400, "link_invalid");
  const r = await toolkit(http, config, "signInWithEmailLink", { email, oobCode });
  if (!r?.idToken) throw new HttpError(400, "link_invalid");
  const who = await verifyFirebaseToken(String(r.idToken), config.projectId, http);
  return { ...who, subject: "mail:" + who.email.toLowerCase(), via: "emailLink" };
}

/** The account's address can differ from the address Google itself vouches for; the owner role needs the latter. */
async function googleAddress(token: string, config: { apiKey: string; authDomain: string }, http: Http): Promise<string> {
  const r = await toolkit(http, config, "lookup", { idToken: token });
  const email = r?.users?.[0]?.providerUserInfo?.find((p: any) => p.providerId === "google.com")?.email;
  if (!email) throw new HttpError(401, "provider_error");
  return String(email);
}

async function addIdentity(env: Env, userId: string, who: Who) {
  const other = await env.DB.prepare("SELECT user_id FROM identities WHERE provider = ? AND subject = ?").bind(who.provider, who.subject).first<{ user_id: string }>();
  if (other && other.user_id !== userId) throw new HttpError(409, "identity_taken");
  await env.DB.prepare("INSERT OR IGNORE INTO identities (provider, subject, user_id, email, via, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(who.provider, who.subject, userId, who.email, who.via, now()).run();
}

const secure = (req: Request) => (new URL(req.url).protocol === "https:" ? "; Secure" : "");
const cookie = (req: Request, name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req)}`;
const readCookie = (req: Request, name: string) => new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{20,64})`).exec(req.headers.get("cookie") ?? "")?.[1] ?? "";

async function newTicket(req: Request, env: Env, who: Who): Promise<string> {
  const ticket = randomId(32);
  await env.DB.prepare("INSERT INTO tickets (ticket_hash, provider, subject, email, name, via, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(await sha256Hex(ticket), who.provider, who.subject, who.email, who.name.slice(0, 40), who.via, now() + FLOW_TTL).run();
  return cookie(req, "tk", ticket, FLOW_TTL / 1000);
}

/** The browser signed in with Firebase and hands over the ID token. */
export async function firebaseSignIn(req: Request, env: Env, s: Session | null, http: Http): Promise<Response> {
  const config = firebaseConfig(env);
  if (!config) throw new HttpError(404, "not_configured");
  await rateLimit(env.DB, "fb:" + clientIp(req), 30, 3600_000);
  const body = await readJson(req);
  let who: Who;
  if (body.emailLink) who = await redeemMailLink(body.emailLink, config, http);
  else {
    const token = String(body.idToken ?? "");
    who = await verifyFirebaseToken(token, config.projectId, http);
    if (who.via === "emailLink") throw new HttpError(401, "provider_error"); // password tokens are never accepted
    if (who.via === "google.com" && isOwnerEmail(env, who.email, who.via)) who = { ...who, email: await googleAddress(token, config, http) };
  }
  if (body.intent === "link") {
    if (!s || !s.approved) throw new HttpError(401, "unauthorized");
    await addIdentity(env, s.userId, who);
    return json({ linked: true });
  }
  return json({ linked: false }, 200, { "set-cookie": await newTicket(req, env, who) });
}

const base = (req: Request, env: Env) => {
  const o = new URL(req.url).origin;
  return origins(env).includes(o) ? o : origins(env)[0];
};
const redirect = (to: string, ...cookies: string[]) => {
  const headers = new Headers({ location: to });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
};

export async function discordStart(req: Request, env: Env, s: Session | null): Promise<Response> {
  if (!discordOn(env)) throw new HttpError(404, "not_configured");
  await rateLimit(env.DB, "oas:" + clientIp(req), 40, 3600_000);
  const link = new URL(req.url).searchParams.get("intent") === "link";
  if (link && (!s || !s.approved)) throw new HttpError(401, "unauthorized");
  const state = randomId(32), verifier = randomId(48);
  await env.DB.prepare("INSERT INTO oauth_states (state_hash, verifier, user_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(state), verifier, link ? s!.userId : null, now() + FLOW_TTL).run();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const q = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID!, redirect_uri: `${base(req, env)}/api/auth/discord/callback`, response_type: "code",
    scope: "identify email", state, code_challenge: challenge, code_challenge_method: "S256", prompt: "consent",
  });
  return redirect(`https://discord.com/oauth2/authorize?${q}`, cookie(req, "ost", state, FLOW_TTL / 1000));
}

export async function discordCallback(req: Request, env: Env, http: Http): Promise<Response> {
  const url = new URL(req.url);
  const clear = cookie(req, "ost", "", 0);
  try {
    const state = url.searchParams.get("state") ?? "";
    // the cookie ties the answer to the browser that started the flow
    if (!discordOn(env) || !state || state !== readCookie(req, "ost")) throw new HttpError(400, "bad_state");
    const row = await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ? RETURNING verifier, user_id, expires_at")
      .bind(await sha256Hex(state)).first<{ verifier: string; user_id: string | null; expires_at: number }>();
    if (!row || row.expires_at < now()) throw new HttpError(400, "bad_state");
    const code = url.searchParams.get("code");
    if (!code) throw new HttpError(400, "cancelled");
    const r = await http("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", code, client_id: env.DISCORD_CLIENT_ID!, client_secret: env.DISCORD_CLIENT_SECRET!,
        code_verifier: row.verifier, redirect_uri: `${base(req, env)}/api/auth/discord/callback`,
      }).toString(),
    });
    const tok = (await r.json().catch(() => null)) as any;
    if (!r.ok || !tok?.access_token) throw new HttpError(401, "provider_error");
    const me = await http("https://discord.com/api/users/@me", { headers: { authorization: `Bearer ${tok.access_token}` } });
    const u = (await me.json().catch(() => null)) as any;
    if (!me.ok || !u?.id) throw new HttpError(401, "provider_error");
    if (!u.email || u.verified !== true) throw new HttpError(403, "email_unverified");
    const who: Who = { provider: "discord", subject: String(u.id), email: u.email, name: String(u.global_name ?? u.username ?? ""), via: "discord" };
    if (row.user_id) {
      await addIdentity(env, row.user_id, who);
      return redirect("/#/profile/linked", clear);
    }
    return redirect("/#/finish", clear, await newTicket(req, env, who));
  } catch (e) {
    return redirect(`/#/finish/${e instanceof HttpError ? e.code : "provider_error"}`, clear);
  }
}

async function ticketRow(req: Request, env: Env) {
  const hash = await sha256Hex(readCookie(req, "tk"));
  const t = await env.DB.prepare("SELECT provider, subject, email, name, via, expires_at FROM tickets WHERE ticket_hash = ?")
    .bind(hash).first<Who & { expires_at: number }>();
  if (!t || t.expires_at < now()) throw new HttpError(400, "ticket_expired");
  const who = await env.DB.prepare("SELECT i.user_id, u.username, u.blocked FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?")
    .bind(t.provider, t.subject).first<{ user_id: string; username: string; blocked: number }>();
  return { ...t, hash, who };
}

export async function ticketInfo(req: Request, env: Env): Promise<Response> {
  const t = await ticketRow(req, env);
  return json({ via: t.via, email: t.email, name: t.name, known: !!t.who, username: t.who?.username ?? null, needsInvite: !t.who && !isOwnerEmail(env, t.email, t.via) });
}

export async function finishTicket(req: Request, env: Env): Promise<Response> {
  await rateLimit(env.DB, "fin:" + clientIp(req), 30, 3600_000);
  const body = await readJson(req);
  const devicePub = validPub(body.devicePub);
  const label = cleanText(body.deviceLabel ?? "Browser", 40, "bad_label");
  const t = await ticketRow(req, env);
  let userId: string;
  if (t.who) {
    if (t.who.blocked) throw new HttpError(403, "blocked");
    userId = t.who.user_id;
  } else {
    userId = await createUser(env, { username: body.username, displayName: body.displayName, invite: body.invite, via: t.via, owner: t.provider === "firebase" && isOwnerEmail(env, t.email, t.via) });
    await addIdentity(env, userId, t);
  }
  const deviceId = await upsertDevice(env, userId, devicePub, label, body.proof);
  await env.DB.prepare("DELETE FROM tickets WHERE ticket_hash = ?").bind(t.hash).run();
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  headers.append("set-cookie", await newSession(env, req, userId, deviceId, t.via));
  headers.append("set-cookie", cookie(req, "tk", "", 0));
  return new Response(JSON.stringify({ user: await publicUser(env, userId), deviceId }), { headers });
}

export async function listIdentities(env: Env, s: Session) {
  return (await env.DB.prepare("SELECT provider, via, email FROM identities WHERE user_id = ? ORDER BY created_at").bind(s.userId).all()).results;
}

export async function unlink(env: Env, s: Session, provider: string): Promise<Response> {
  const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM identities WHERE user_id = ?1 AND provider <> ?2) + (SELECT COUNT(*) FROM credentials WHERE user_id = ?1) AS n")
    .bind(s.userId, provider).first<{ n: number }>();
  if (!n?.n) throw new HttpError(409, "last_login");
  await env.DB.prepare("DELETE FROM identities WHERE user_id = ? AND provider = ?").bind(s.userId, provider).run();
  return json({ ok: true });
}
