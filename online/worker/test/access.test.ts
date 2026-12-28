import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url, sha256Hex, unb64url } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
const pushes: any[] = [];
const wa: WebAuthnApi = {
  async registrationOptions() { return { options: {}, challenge: "r" }; },
  async verifyRegistration({ response }) { return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" }; },
  async authenticationOptions() { return { options: {}, challenge: "a" }; },
  async verifyAuthentication() { return { counter: 1 }; },
};

// a signing key that stands in for Google's
let google: CryptoKeyPair, jwk: any;
beforeAll(async () => {
  google = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  jwk = { ...(await crypto.subtle.exportKey("jwk", google.publicKey)), kid: "test-key" };
});
const part = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
async function idToken(claims: Record<string, unknown> = {}, head: Record<string, unknown> = {}) {
  const t = Math.floor(Date.now() / 1000);
  const body = part({ alg: "RS256", kid: "test-key", ...head }) + "." + part({
    aud: "proj", iss: "https://securetoken.google.com/proj", sub: "uid-1", iat: t, auth_time: t, exp: t + 3600,
    email: "new@example.com", email_verified: true, firebase: { sign_in_provider: "google.com" }, ...claims,
  });
  return body + "." + b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", google.privateKey, new TextEncoder().encode(body))));
}
const http = (async (url: string, init?: any) => {
  const sent = init?.body && String(url).includes("identitytoolkit") ? JSON.parse(init.body) : null;
  if (String(url).includes("signInWithEmailLink")) {
    if (sent.oobCode !== "from-mailbox") return new Response("no", { status: 400 });
    return Response.json({ idToken: await idToken({ sub: "squatted-uid", email: sent.email, firebase: { sign_in_provider: "password" } }) });
  }
  if (String(url).includes("accounts:lookup")) {
    const c = JSON.parse(new TextDecoder().decode(unb64url(sent.idToken.split(".")[1])));
    return Response.json({ users: [{ providerUserInfo: [{ providerId: "google.com", email: c.googleEmail ?? c.email }] }] });
  }
  if (String(url).includes("securetoken@system")) return Response.json({ keys: [jwk] });
  if (String(url).includes("oauth2/token")) return Response.json({ access_token: "at" });
  if (String(url).includes("users/@me")) return Response.json({ id: "d1", email: "d@example.com", verified: true, username: "disco" });
  return new Response("no", { status: 404 });
}) as typeof fetch;

function makeEnv(extra: Partial<Env> = {}): Env {
  const hub = { idFromName: (n: string) => n, get: (n: string) => ({ fetch: async (url: string, init?: any) => { pushes.push({ to: n, url, body: init?.body ? JSON.parse(init.body) : null }); return Response.json({ ok: true }); } }) };
  return {
    DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap",
    FIREBASE_API_KEY: "k", FIREBASE_AUTH_DOMAIN: "proj.firebaseapp.com", FIREBASE_PROJECT_ID: "proj", FIREBASE_APP_ID: "app", ...extra,
  } as Env;
}
async function call(env: Env, method: string, path: string, body?: unknown, cookie = "", headers: Record<string, string> = {}, via: typeof fetch = http) {
  const res = await route(new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, "content-type": "application/json", cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, wa, via)
    .catch((e) => Response.json({ error: e.code ?? String(e) }, { status: e.status ?? 500 }));
  const text = await res.text();
  const cookies = ((res.headers as any).getSetCookie() as string[]).map((c) => c.split(";")[0]).filter((c) => !c.endsWith("="));
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: cookies.join("; "), location: res.headers.get("location") };
}

let n = 0;
/** a real X25519 device key, so proofs can be computed like the browser does */
async function device() {
  const pair = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]) as CryptoKeyPair;
  const pub = b64url(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer));
  const prove = async (env: Env) => {
    const c = (await call(env, "POST", "/api/auth/device-challenge", {})).json;
    const server = await crypto.subtle.importKey("raw", unb64url(c.serverPub) as BufferSource as any, { name: "X25519" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: server } as any, pair.privateKey, 256));
    return { cid: c.cid, mac: await sha256Hex(b64url(shared) + c.cid) };
  };
  return { pub, prove };
}
/** an invite written straight into the database; approve = the owner still accepts the person */
let codes = 0;
async function askCode(env: Env, approve = true): Promise<string> {
  const code = "test-code-" + ++codes;
  await env.DB.prepare("INSERT INTO invites (code_hash, created_by, note, created_at, expires_at, max_uses, needs_approval) VALUES (?, (SELECT id FROM users LIMIT 1), '', ?, ?, 1, ?)")
    .bind(await sha256Hex(code), Date.now(), Date.now() + 3600_000, approve ? 1 : 0).run();
  return code;
}
async function register(env: Env, username: string, invite = "", pub?: string) {
  if (!invite) invite = await askCode(env);
  const o = await call(env, "POST", "/api/auth/register/options", { username, invite });
  expect(o.status).toBe(200);
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub: pub ?? (await device()).pub, displayName: username, response: { id: "cred" + ++n } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id as string, cred: "cred" + n, deviceId: v.json.deviceId as string };
}
async function login(env: Env, cred: string, pub: string, proof?: unknown) {
  const o = await call(env, "POST", "/api/auth/login/options", {});
  return call(env, "POST", "/api/auth/login/verify", { cid: o.json.cid, devicePub: pub, proof, response: { id: cred } });
}

let env: Env;
beforeEach(() => { env = makeEnv(); pushes.length = 0; });

describe("waiting room", () => {
  it("lets a person with an asking code wait, locked out of everything, until the owner accepts", async () => {
    const admin = await register(env, "alice", "boot-strap");
    const bob = await register(env, "bob");
    expect((await call(env, "GET", "/api/me", undefined, bob.cookie)).json.status).toBe("waiting");
    for (const [m, p] of [["GET", "/api/friends"], ["POST", "/api/friends/request"], ["GET", "/api/inbox"], ["GET", "/api/ws"], ["GET", "/api/groups"], ["GET", "/api/party"], ["PATCH", "/api/me"], ["GET", "/api/parent/children"], ["GET", "/api/ice"]]) {
      const r = await call(env, m, p, m === "GET" ? undefined : {}, bob.cookie);
      expect([p, r.status, r.json.error]).toEqual([p, 403, "waiting"]);
    }
    expect((await call(env, "POST", "/api/friends/request", { username: "bob" }, admin.cookie)).json.error).toBe("user_not_found");
    const list = (await call(env, "GET", "/api/admin", undefined, admin.cookie)).json;
    expect(list.requests.map((r: any) => [r.username, r.via])).toEqual([["bob", "passkey"]]);
    expect(list.users.map((u: any) => u.username)).toEqual(["alice"]);
    expect(pushes.some((p) => p.to === admin.id && p.body?.type === "requests")).toBe(true);
    expect((await call(env, "POST", `/api/admin/requests/${bob.id}`, { action: "accept" }, bob.cookie)).status).toBe(403);
    expect((await call(env, "POST", `/api/admin/requests/${bob.id}`, { action: "accept" }, admin.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/friends", undefined, bob.cookie)).status).toBe(200);
  });

  it("declined people can ask again only after a day, blocked people never, waiting people can withdraw", async () => {
    const admin = await register(env, "alice", "boot-strap");
    const bob = await register(env, "bob");
    await call(env, "POST", `/api/admin/requests/${bob.id}`, { action: "decline" }, admin.cookie);
    expect((await call(env, "POST", "/api/me/request-again", {}, bob.cookie)).json.error).toBe("too_soon");
    expect((await call(env, "DELETE", "/api/me", undefined, bob.cookie)).status).toBe(403);
    await env.DB.prepare("UPDATE users SET decided_at = 1 WHERE id = ?").bind(bob.id).run();
    expect((await call(env, "POST", "/api/me/request-again", {}, bob.cookie)).status).toBe(200);
    await call(env, "POST", `/api/admin/requests/${bob.id}`, { action: "block" }, admin.cookie);
    expect((await call(env, "GET", "/api/me", undefined, bob.cookie)).status).toBe(403);
    expect((await login(env, bob.cred, (await device()).pub)).json.error).toBe("blocked");
    const eve = await register(env, "eve");
    expect((await call(env, "DELETE", "/api/me", undefined, eve.cookie)).status).toBe(200);
  });

  it("needs a code for the very first account", async () => {
    expect((await call(env, "POST", "/api/auth/register/options", { username: "first", invite: "" })).status).toBe(403);
  });

  it("invites have a use limit and can be revoked", async () => {
    const admin = await register(env, "alice", "boot-strap");
    const two = (await call(env, "POST", "/api/admin/invites", { uses: 2, approve: false }, admin.cookie)).json.code;
    await register(env, "bob1", two); await register(env, "bob2", two);
    expect((await call(env, "POST", "/api/auth/register/options", { username: "bob3", invite: two })).json.error).toBe("invite_invalid");
    const code = (await call(env, "POST", "/api/admin/invites", { approve: false }, admin.cookie)).json.code;
    await call(env, "DELETE", `/api/admin/invites/${await sha256Hex(code)}`, undefined, admin.cookie);
    expect((await call(env, "POST", "/api/auth/register/options", { username: "bob4", invite: code })).json.error).toBe("invite_invalid");
  });
});

describe("Firebase and Discord sign-in", () => {
  const signIn = async (token: string, cookie = "", intent?: string) => call(env, "POST", "/api/auth/firebase", { idToken: token, intent }, cookie);

  it("rejects tokens that are not exactly right", async () => {
    const t = Math.floor(Date.now() / 1000);
    const good = await idToken();
    const forged = good.slice(0, good.lastIndexOf(".")) + "." + b64url(new Uint8Array(256));
    for (const bad of [await idToken({ aud: "other" }), await idToken({ iss: "https://evil" }), await idToken({ exp: t - 10 }), await idToken({}, { alg: "none" }), await idToken({}, { kid: "nope" }), forged, "a.b.c"]) {
      expect((await signIn(bad)).status).toBe(401);
    }
    expect((await signIn(await idToken({ email_verified: false }))).json.error).toBe("email_unverified");
    expect((await signIn(good)).status).toBe(200);
  });

  it("creates a waiting account with an asking code and signs the same person in again", async () => {
    await register(env, "alice", "boot-strap");
    const r = await signIn(await idToken());
    expect((await call(env, "GET", "/api/auth/ticket", undefined, r.cookie)).json).toMatchObject({ known: false, via: "google.com" });
    const d = await device();
    const done = await call(env, "POST", "/api/auth/finish", { username: "newbie", devicePub: d.pub, invite: await askCode(env) }, r.cookie);
    expect(done.status).toBe(200);
    expect((await call(env, "GET", "/api/me", undefined, done.cookie)).json.status).toBe("waiting");
    const again = await signIn(await idToken());
    expect((await call(env, "GET", "/api/auth/ticket", undefined, again.cookie)).json.known).toBe(true);
    // the same key needs proof that the browser really holds it
    expect((await call(env, "POST", "/api/auth/finish", { devicePub: d.pub }, again.cookie)).json.error).toBe("device_proof");
    expect((await call(env, "POST", "/api/auth/finish", { devicePub: d.pub, proof: await d.prove(env) }, again.cookie)).status).toBe(200);
  });

  it("links only for a signed-in person and never removes the last way in", async () => {
    const admin = await register(env, "alice", "boot-strap");
    expect((await signIn(await idToken(), "", "link")).status).toBe(401);
    expect((await signIn(await idToken(), admin.cookie, "link")).json.linked).toBe(true);
    expect((await call(env, "GET", "/api/me", undefined, admin.cookie)).json.identities[0].via).toBe("google.com");
    expect((await call(env, "DELETE", "/api/identities/firebase", undefined, admin.cookie)).status).toBe(200);
    await signIn(await idToken(), admin.cookie, "link");
    await env.DB.prepare("DELETE FROM credentials").run();
    expect((await call(env, "DELETE", "/api/identities/firebase", undefined, admin.cookie)).json.error).toBe("last_login");
  });

  it("offers nothing that is not configured", async () => {
    env = makeEnv({ FIREBASE_API_KEY: undefined });
    expect((await call(env, "GET", "/api/auth/providers")).json).toEqual({ firebase: null, discord: false });
    expect((await signIn(await idToken())).status).toBe(404);
    expect((await call(env, "GET", "/api/auth/discord/start")).status).toBe(404);
  });

  it("runs the Discord code flow with state bound to the browser", async () => {
    env = makeEnv({ DISCORD_CLIENT_ID: "id", DISCORD_CLIENT_SECRET: "s" });
    const start = await call(env, "GET", "/api/auth/discord/start");
    const state = new URL(start.location!).searchParams.get("state")!;
    expect(new URL(start.location!).searchParams.get("code_challenge_method")).toBe("S256");
    expect((await call(env, "GET", `/api/auth/discord/callback?code=c&state=${state}`)).location).toBe("/#/finish/bad_state");
    const back = await call(env, "GET", `/api/auth/discord/callback?code=c&state=${state}`, undefined, start.cookie);
    expect(back.location).toBe("/#/finish");
    expect((await call(env, "GET", "/api/auth/ticket", undefined, back.cookie)).json.via).toBe("discord");
  });
});

describe("new devices and the app", () => {
  it("keeps a second device outside until a trusted one approves it", async () => {
    const d1 = await device(), d2 = await device();
    const a = await register(env, "alice", "boot-strap", d1.pub);
    const second = await login(env, a.cred, d2.pub);
    expect((await call(env, "GET", "/api/me", undefined, second.cookie)).json.approved).toBe(false);
    expect((await call(env, "GET", "/api/friends", undefined, second.cookie)).json.error).toBe("device_pending");
    expect((await call(env, "GET", "/api/ws", undefined, second.cookie)).json.error).toBe("device_pending");
    expect((await call(env, "POST", "/api/devices/approve", { id: second.json.deviceId }, a.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/friends", undefined, second.cookie)).status).toBe(200);
  });

  it("lets a restored backup take over the old device, only with proof", async () => {
    const d1 = await device(), d2 = await device();
    const a = await register(env, "alice", "boot-strap", d1.pub);
    expect((await call(env, "PUT", "/api/backup", { pub: d1.pub, blob: "A".repeat(96) }, a.cookie)).status).toBe(200);
    const second = await login(env, a.cred, d2.pub);
    expect((await call(env, "GET", "/api/backup", undefined, second.cookie)).json.backup.pub).toBe(d1.pub);
    expect((await call(env, "POST", "/api/devices/adopt", { pub: d1.pub }, second.cookie)).status).toBe(403);
    expect((await call(env, "POST", "/api/devices/adopt", { pub: d1.pub, proof: await d1.prove(env) }, second.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/me", undefined, second.cookie)).json).toMatchObject({ approved: true, deviceId: a.deviceId });
  });

  it("can start over when every other device is lost", async () => {
    const a = await register(env, "alice", "boot-strap");
    const second = await login(env, a.cred, (await device()).pub);
    expect((await call(env, "POST", "/api/devices/reset", {}, second.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/friends", undefined, second.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/me", undefined, a.cookie)).status).toBe(401);
  });

  it("links the desktop app with a short code and a bearer token", async () => {
    const a = await register(env, "alice", "boot-strap");
    const d = await device();
    const app = (method: string, path: string, body?: unknown, token?: string) => call(env, method, path, body, "", { origin: "", ...(token ? { authorization: `Bearer ${token}` } : {}) });
    const s = (await call(env, "POST", "/api/app/device/start", { devicePub: d.pub, label: "Obsydyn PC" })).json;
    expect(s.userCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const poll = () => call(env, "POST", "/api/app/device/token", { deviceCode: s.deviceCode });
    expect((await poll()).json.status).toBe("pending");
    expect((await call(env, "GET", `/api/devices/link/${s.userCode}`, undefined, a.cookie)).json.label).toBe("Obsydyn PC");
    expect((await call(env, "POST", "/api/devices/link", { code: s.userCode.toLowerCase(), approve: true }, a.cookie)).status).toBe(200);
    const got = (await poll()).json;
    expect(got.status).toBe("ok");
    expect((await poll()).status).toBe(400);
    expect((await app("GET", "/api/friends", undefined, got.token)).status).toBe(200);
    expect((await app("GET", "/api/inbox", undefined, got.token)).status).toBe(200);
    expect((await app("PATCH", "/api/me", { displayName: "From app" }, got.token)).status).toBe(200);
    expect((await app("GET", "/api/friends", undefined, "x".repeat(40))).status).toBe(401);
    // a bad bearer header never falls back to the cookie
    expect((await call(env, "GET", "/api/friends", undefined, a.cookie, { authorization: "Bearer nope" })).status).toBe(401);
  });
});

describe("owner's page", () => {
  it("refuses everyone who is not the owner and removes members for good", async () => {
    const env = makeEnv();
    const owner = await register(env, "alice", "boot-strap");
    const code = (await call(env, "POST", "/api/admin/invites", { uses: 2, approve: false }, owner.cookie)).json.code;
    const bob = await register(env, "bobby", code);
    const id = async (cookie: string) => (await call(env, "GET", "/api/me", undefined, cookie)).json.user.id;
    const [ownerId, bobId] = [await id(owner.cookie), await id(bob.cookie)];
    for (const [method, path, body] of [["GET", "/api/admin"], ["POST", "/api/admin/invites", { approve: false }], ["DELETE", "/api/admin/users/" + ownerId], ["POST", "/api/admin/block/" + ownerId, { blocked: true }], ["POST", "/api/admin/requests/" + ownerId, { action: "block" }]] as const) {
      expect((await call(env, method, path, body, bob.cookie)).status, method + " " + path).toBe(403);
    }
    expect((await call(env, "DELETE", "/api/admin/users/" + ownerId, undefined, owner.cookie)).status).toBe(400);
    expect((await call(env, "DELETE", "/api/admin/users/" + bobId, undefined, owner.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/me", undefined, bob.cookie)).status).toBe(401);
    expect((await call(env, "GET", "/api/admin", undefined, owner.cookie)).json.users).toHaveLength(1);
  });
});

describe("what the desktop app relies on", () => {
  it("signs out with its token, leaves the device list, can link again; blocked is a clear 403", async () => {
    const env = makeEnv();
    const owner = await register(env, "alice", "boot-strap");
    const code = (await call(env, "POST", "/api/admin/invites", { uses: 2, approve: false }, owner.cookie)).json.code;
    const bob = await register(env, "bobby", code);
    const d = await device();
    const app = (method: string, path: string, token: string, body?: unknown) => call(env, method, path, body, "", { origin: "", authorization: `Bearer ${token}` });
    const link = async () => {
      const s = (await call(env, "POST", "/api/app/device/start", { devicePub: d.pub, label: "PC" })).json;
      await call(env, "POST", "/api/devices/link", { code: s.userCode, approve: true }, bob.cookie);
      return (await call(env, "POST", "/api/app/device/token", { deviceCode: s.deviceCode })).json;
    };
    const listed = async () => (await call(env, "GET", "/api/me", undefined, bob.cookie)).json.devices.filter((x: any) => !x.revoked).length;
    const first = await link();
    expect(await listed()).toBe(2);
    expect((await app("POST", "/api/auth/logout", first.token, {})).status).toBe(200);
    expect((await app("GET", "/api/friends", first.token)).status).toBe(401);
    expect(await listed()).toBe(1);
    const second = await link();
    expect((await app("GET", "/api/friends", second.token)).status).toBe(200);
    const bobId = (await call(env, "GET", "/api/me", undefined, bob.cookie)).json.user.id;
    await call(env, "POST", "/api/admin/block/" + bobId, { blocked: true }, owner.cookie);
    for (const r of [await app("GET", "/api/friends", second.token), await call(env, "GET", "/api/me", undefined, bob.cookie)]) {
      expect([r.status, r.json.error]).toEqual([403, "blocked"]);
    }
  });
});

// Full path with tokens issued by the Firebase Auth emulator (no account, no login). The emulator does not sign
// its tokens, so the test signs the unchanged claims with its own key; the server code is exactly the real one.
//   firebase emulators:start --only auth --project demo-obsydyn
//   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npx vitest run
const EMU = process.env.FIREBASE_AUTH_EMULATOR_HOST;
describe.skipIf(!EMU)("sign-in with tokens from the Firebase Auth emulator", () => {
  const project = "demo-obsydyn";
  const rest = async (path: string, body?: unknown) => {
    const r = await fetch(`http://${EMU}/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const j = (await r.json()) as any;
    if (!r.ok) throw new Error(path + ": " + JSON.stringify(j));
    return j;
  };
  const toolkit = (what: string, body: unknown) => rest(`identitytoolkit.googleapis.com/v1/accounts:${what}?key=fake`, body);
  const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
  const sign = async (claims: unknown) => {
    const body = part({ alg: "RS256", kid: "test-key" }) + "." + part(claims);
    return body + "." + b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", google.privateKey, new TextEncoder().encode(body))));
  };
  const viaProvider = async (providerId: string, sub: string, email: string, verified = true) =>
    claimsOf((await toolkit("signInWithIdp", { requestUri: "http://localhost", returnSecureToken: true, postBody: `providerId=${providerId}&id_token=${encodeURIComponent(JSON.stringify({ sub, email, email_verified: verified }))}` })).idToken);
  const viaMailLink = async (email: string) => {
    await toolkit("sendOobCode", { requestType: "EMAIL_SIGNIN", email, continueUrl: ORIGIN + "/?fb=login" });
    const { oobCodes } = await rest(`emulator/v1/projects/${project}/oobCodes`);
    return { email, oobCode: oobCodes.filter((c: any) => c.email === email).at(-1).oobCode as string };
  };

  it("Google, Microsoft, GitHub and email link: waiting, approval, linking and the refusals", async () => {
    const env = makeEnv({ FIREBASE_PROJECT_ID: project, FIREBASE_AUTH_DOMAIN: project + ".firebaseapp.com" });
    const owner = await register(env, "alice", "boot-strap");
    // a mail code is redeemed by the server against the emulator; other sign-ins hand over a re-signed token
    const emu = (async (url: any, init?: any) => String(url).includes("signInWithEmailLink")
      ? Response.json({ idToken: await sign(claimsOf((await toolkit("signInWithEmailLink", JSON.parse(init.body))).idToken)) })
      : http(url, init)) as typeof fetch;
    const signIn = async (claims: any, cookie = "", intent?: string) =>
      call(env, "POST", "/api/auth/firebase", claims.oobCode ? { emailLink: claims, intent } : { idToken: await sign(claims), intent }, cookie, {}, emu);

    const people = [
      ["google", await viaProvider("google.com", "g1", "g@example.com"), "google.com"],
      ["micro", await viaProvider("microsoft.com", "m1", "m@example.com"), "microsoft.com"],
      ["github", await viaProvider("github.com", "h1", "h@example.com"), "github.com"],
      ["mail", await viaMailLink("mail@example.com"), "emailLink"],
    ] as const;
    for (const [name, claims, via] of people) {
      if (!("oobCode" in claims)) expect((claims as any).aud, name).toBe(project);
      const first = await signIn(claims);
      expect(first.status, name).toBe(200);
      const done = await call(env, "POST", "/api/auth/finish", { username: name + "user", invite: await askCode(env), devicePub: (await device()).pub, deviceLabel: "t" }, first.cookie);
      expect(done.status, name + " " + JSON.stringify(done.json)).toBe(200);
      const cookie = done.cookie;
      expect((await call(env, "GET", "/api/friends", undefined, cookie)).status, name).toBe(403);
      const req = (await call(env, "GET", "/api/admin", undefined, owner.cookie)).json.requests.find((r: any) => r.username === name + "user");
      expect(req.via, name).toBe(via);
      await call(env, "POST", "/api/admin/requests/" + req.id, { action: "accept" }, owner.cookie);
      expect((await call(env, "GET", "/api/friends", undefined, cookie)).status, name).toBe(200);
    }

    // the owner adds Google as a second way in to the existing passkey account
    const own = await viaProvider("google.com", "owner-g", "owner@example.com");
    expect((await signIn(own, owner.cookie, "link")).json.linked).toBe(true);
    expect((await call(env, "GET", "/api/me", undefined, owner.cookie)).json.identities).toHaveLength(1);

    const good = people[0][1] as any;
    const t = Math.floor(Date.now() / 1000);
    expect((await signIn({ ...good, aud: "other", iss: "https://securetoken.google.com/other" })).status).toBe(401);
    expect((await signIn({ ...good, iat: t - 7200, auth_time: t - 7200, exp: t - 3600 })).status).toBe(401);
    const unverified = await signIn(await viaProvider("microsoft.com", "m2", "raw@example.com", false));
    expect([unverified.status, unverified.json.error]).toEqual([403, "email_unverified"]);
  });
});

describe("mandatory invites and the owner", () => {
  const OWNER = "owner@example.com";
  const firebase = async (env: Env, claims: Record<string, unknown>) => call(env, "POST", "/api/auth/firebase", { idToken: await idToken(claims) });
  const finish = async (env: Env, cookie: string, username: string, invite?: string) =>
    call(env, "POST", "/api/auth/finish", { username, invite, devicePub: (await device()).pub, deviceLabel: "t" }, cookie);
  const as = (provider: string, email = OWNER, sub = provider) => ({ sub, email, firebase: { sign_in_provider: provider } });

  it("creates no account without a code, by any method", async () => {
    const env = makeEnv();
    await register(env, "alice", "boot-strap");
    expect((await call(env, "POST", "/api/auth/register/options", { username: "bobby" })).json.error).toBe("invite_required");
    const s = await firebase(env, as("google.com", "new@example.com"));
    expect((await call(env, "GET", "/api/auth/ticket", undefined, s.cookie)).json.needsInvite).toBe(true);
    expect((await finish(env, s.cookie, "bobby")).json.error).toBe("invite_required");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>())!.n).toBe(1);
  });

  it("lets the code decide whether the owner still has to accept", async () => {
    const env = makeEnv();
    const a = await register(env, "alice", "boot-strap");
    for (const [name, body, status] of [["asks", {}, "waiting"], ["direct", { approve: false }, "approved"]] as const) {
      const made = (await call(env, "POST", "/api/admin/invites", body, a.cookie)).json;
      const u = await register(env, name, made.code);
      expect((await call(env, "GET", "/api/me", undefined, u.cookie)).json.status).toBe(status);
    }
  });

  it("makes the named address admin without a code, only through Google or the e-mail link", async () => {
    for (const provider of ["google.com", "emailLink"]) {
      const env = makeEnv({ ADMIN_EMAILS: " other@example.com, Owner@Example.com " });
      const s = provider === "google.com" ? await firebase(env, as(provider)) : await call(env, "POST", "/api/auth/firebase", { emailLink: { email: OWNER, oobCode: "from-mailbox" } });
      expect((await call(env, "GET", "/api/auth/ticket", undefined, s.cookie)).json.needsInvite).toBe(false);
      const done = await finish(env, s.cookie, "boss");
      expect(done.json.user.isAdmin, provider).toBe(true);
      expect((await call(env, "GET", "/api/me", undefined, done.cookie)).json.status).toBe("approved");
    }
    for (const provider of ["microsoft.com", "github.com"]) {
      const env = makeEnv({ ADMIN_EMAILS: OWNER });
      const s = await firebase(env, as(provider));
      expect((await finish(env, s.cookie, "boss")).json.error, provider).toBe("invite_required");
    }
    const env = makeEnv({ ADMIN_EMAILS: OWNER });
    expect((await firebase(env, { ...as("google.com"), email_verified: false })).status).toBe(403);
    const other = await firebase(env, as("google.com", "someone@example.com"));
    expect((await finish(env, other.cookie, "guest")).json.error).toBe("invite_required");
  });

  it("refuses password tokens, wrong mail codes and a Google login whose own address differs", async () => {
    const env = makeEnv({ ADMIN_EMAILS: OWNER });
    expect((await firebase(env, as("password"))).status).toBe(401);
    expect((await call(env, "POST", "/api/auth/firebase", { emailLink: { email: OWNER, oobCode: "guess" } })).json.error).toBe("link_invalid");
    const s = await firebase(env, { ...as("google.com"), googleEmail: "intruder@example.com" });
    expect((await finish(env, s.cookie, "guest")).json.error).toBe("invite_required");
  });

  it("promotes an existing account with that address, and admins cannot be blocked or removed", async () => {
    const env = makeEnv();
    const a = await register(env, "alice", "boot-strap");
    const s = await firebase(env, as("google.com"));
    const late = await finish(env, s.cookie, "later", await askCode(env, false));
    expect(late.json.user.isAdmin).toBe(false);
    env.ADMIN_EMAILS = OWNER;
    const me = (await call(env, "GET", "/api/me", undefined, late.cookie)).json;
    expect(me.user.isAdmin).toBe(true);
    expect((await call(env, "POST", "/api/admin/block/" + me.user.id, { blocked: true }, a.cookie)).status).toBe(400);
    expect((await call(env, "DELETE", "/api/admin/users/" + me.user.id, undefined, a.cookie)).status).toBe(400);
    const list = JSON.stringify((await call(env, "GET", "/api/admin", undefined, a.cookie)).json);
    expect(list).not.toContain(OWNER);
  });

  it("tells the app what this server is, and nothing personal", async () => {
    const env = makeEnv({ ADMIN_EMAILS: OWNER, SERVER_NAME: "Familie Beispiel" });
    const r = await call(env, "GET", "/api/server-info", undefined, "", { origin: "" });
    expect(r.json).toEqual({ product: "obsydyn-online", protocol: 1, minProtocol: 1, name: "Familie Beispiel" });
  });
});

describe("a live server", () => {
  const live = { RP_ID: "hub.example.workers.dev" };
  const options = (env: Env, invite: string) => call(env, "POST", "/api/auth/register/options", { username: "alice", invite });

  it("answers nothing before its secrets are set", async () => {
    const env = makeEnv({ ...live, BOOTSTRAP_INVITE: undefined });
    for (const [m, p] of [["GET", "/api/auth/providers"], ["POST", "/api/auth/register/options"], ["GET", "/api/server-info"]]) {
      expect((await call(env, m, p, m === "GET" ? undefined : {})).json.error, p).toBe("not_set_up");
    }
    expect((await call(env, "GET", "/api/health")).status).toBe(200);
  });

  it("never honours the local development code or a short one", async () => {
    for (const code of ["dev-bootstrap-invite", "boot-strap"]) {
      const env = makeEnv({ ...live, BOOTSTRAP_INVITE: code, ADMIN_EMAILS: "owner@example.com" });
      expect((await options(env, code)).json.error, code).toBe("invite_invalid");
    }
    expect((await options(makeEnv({ ...live, BOOTSTRAP_INVITE: "a-long-random-start-code" }), "a-long-random-start-code")).status).toBe(200);
  });

  it("lets a single-use code in only once, even when two arrive together", async () => {
    const env = makeEnv();
    await register(env, "alice", "boot-strap");
    const code = await askCode(env, false);
    const pair = await Promise.all(["one", "two"].map(async (u) => {
      const o = await call(env, "POST", "/api/auth/register/options", { username: u, invite: code });
      return call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite: code, devicePub: (await device()).pub, displayName: u, response: { id: "cred-" + u } });
    }));
    expect(pair.map((r) => r.status).sort()).toEqual([200, 403]);
  });

  it("never lets one person delete another device's messages", async () => {
    const env = makeEnv();
    const a = await register(env, "alice", "boot-strap");
    const b = await register(env, "bobby", await askCode(env, false));
    await env.DB.prepare("INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES ('m', 'm', ?, ?, 'x', ?, 'b', ?)").bind(b.id, b.id, a.deviceId, Date.now()).run();
    await call(env, "DELETE", "/api/devices/" + a.deviceId, undefined, b.cookie);
    // a third person "removing" the sender as a friend must not touch the first one's copy either
    const c = await register(env, "carol", await askCode(env, false));
    await call(env, "DELETE", "/api/friends/" + b.id, undefined, c.cookie);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM messages").first<{ n: number }>())!.n).toBe(1);
  });

  it("asks search engines to stay away", async () => {
    const env = makeEnv();
    const res = await (await import("../src/index")).default.fetch(new Request(ORIGIN + "/"), env);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
  });
});

describe("signing out", () => {
  const me = async (env: Env, cookie: string) => (await call(env, "GET", "/api/me", undefined, cookie)).status;
  const out = (env: Env, cookie: string) => call(env, "POST", "/api/auth/logout", {}, cookie);
  const subs = async (env: Env) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())!.n;

  it("ends a passkey session on the server and forgets that browser's push subscription", async () => {
    const env = makeEnv();
    const a = await register(env, "alice", "boot-strap");
    expect((await call(env, "POST", "/api/push/subscribe", { endpoint: "https://web.push.apple.com/x" }, a.cookie)).status).toBe(200);
    expect(await subs(env)).toBe(1);
    expect((await out(env, a.cookie)).status).toBe(200);
    expect([await me(env, a.cookie), await subs(env)]).toEqual([401, 0]);
  });

  it("ends a session that came from a signed Google token", async () => {
    const env = makeEnv();
    await register(env, "alice", "boot-strap");
    const s = await call(env, "POST", "/api/auth/firebase", { idToken: await idToken({ sub: "g-out", email: "out@example.com" }) });
    const done = await call(env, "POST", "/api/auth/finish", { username: "gina", invite: await askCode(env, false), devicePub: (await device()).pub, deviceLabel: "t" }, s.cookie);
    expect(done.status).toBe(200);
    expect(await me(env, done.cookie)).toBe(200);
    await out(env, done.cookie);
    expect(await me(env, done.cookie)).toBe(401);
  });
});
