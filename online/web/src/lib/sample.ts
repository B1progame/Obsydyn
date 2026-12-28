// Acts as the Obsydyn app (see online/APP-CONTRACT.md): links a child and uploads sample reports
// through the real API. Local testing only (dev server or VITE_DEMO=1).
import { api } from "./api";
import { b64url, generateKeyPair, sealJson, sha256Hex } from "./crypto";
import { sampleReports } from "./reports";

export async function seedSample(nickname: string): Promise<string> {
  const app = generateKeyPair();
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
  await api("POST", "/api/app/link/offer", { codeHash: await sha256Hex(code), tokenHash: await sha256Hex(token), appPub: b64url(app.pub) });
  const linked = await api("POST", "/api/parent/link", { code, nickname });
  const auth = { authorization: "Bearer " + token, "content-type": "application/json" };
  const keys = await (await fetch("/api/app/keys", { headers: auth })).json();
  for (const { kind, key, data } of sampleReports()) {
    const copies = keys.parentDevices.map((d: any) => ({ device: d.id, blob: sealJson(data, app, d.pub) }));
    const r = await fetch("/api/app/report", { method: "PUT", headers: auth, body: JSON.stringify({ kind, key, copies }) });
    if (!r.ok) throw new Error("report " + r.status);
  }
  return linked.id;
}
