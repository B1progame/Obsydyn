// My PC, friends' trophies, mute and block. Everything about games arrives sealed and is opened here.
import { refreshPics } from "./pics/pics.svelte";
import { api } from "./api";
import { openJson, sealJson, approvedOnly, b64url } from "./crypto";
import { app, myKey, onPush, onQuiet, refreshFriends, friendOf, type Person } from "./state.svelte";

export interface PcGame { id: string; title: string; min?: number; last?: number }
export interface PcSnapshot {
  name: string; at: number; allowStart: boolean; running: string | null;
  drives: { name: string; free: number; total: number }[];
  downloads: { title: string; pct: number; state: string }[];
  games: PcGame[];
  /** set by a PC that can send its Wrapped; the records are checked in lib/wrapped/data.ts */
  wrapv?: number;
  wrapped?: unknown[];
}
export interface Pc { device: string; label: string; online: boolean; at: number; data: PcSnapshot }
export interface Trophies { earned: number; total: number; games: number; showcase: { name: string; game: string }[]; latest: { name: string; game: string; at: number }[] }

export const extras = $state({
  blocked: [] as Person[],
  /** conversation id -> until (0 = until switched on again) */
  mutes: {} as Record<string, number>,
  pcs: [] as Pc[],
  pcsLoaded: false,
});

export const isMuted = (conv: string) => conv in extras.mutes && (extras.mutes[conv] === 0 || extras.mutes[conv] > Date.now());
export const isBlocked = (id: string) => !!friendOf(id)?.blocked || extras.blocked.some((p) => p.id === id);

export async function loadMutes() {
  const r = await api("GET", "/api/mutes");
  extras.mutes = Object.fromEntries((r.mutes as { conv: string; until: number }[]).map((m) => [m.conv, m.until]));
}
export async function loadBlocks() { extras.blocked = (await api("GET", "/api/blocks")).blocked; }
export async function setMute(conv: string, hours: 0 | 1 | 8 | null) {
  await api("PUT", "/api/mutes", { conv, hours });
  await loadMutes();
}
export async function setBlock(userId: string, on: boolean) {
  await (on ? api("POST", "/api/blocks", { userId }) : api("DELETE", "/api/blocks/" + userId));
  await Promise.all([loadBlocks(), refreshFriends()]);
}

const pubOfOwn = (device: string) => approvedOnly(app.devices).find((d) => d.id === device)?.pub;

export async function loadPcs() {
  const r = await api("GET", "/api/pc");
  const out: Pc[] = [];
  for (const p of r.pcs as { device: string; label: string; blob: string; at: number; online: boolean }[]) {
    const pub = pubOfOwn(p.device);
    if (!pub) continue;
    try {
      const data = openJson<PcSnapshot & { t: string }>(p.blob, myKey(), pub);
      if (data.t === "pc" && Array.isArray(data.games)) out.push({ device: p.device, label: p.label, online: p.online, at: p.at, data });
    } catch { /* sealed for an older key of this browser */ }
  }
  extras.pcs = out;
  extras.pcsLoaded = true;
  void refreshPics();
}

const waiting = new Map<string, (status: string) => void>();

/** Asks the PC to start one game of its own list. Resolves with what the PC answered. */
export async function startOnPc(pc: Pc, game: string): Promise<string> {
  const pub = pubOfOwn(pc.device);
  if (!pub) return "error";
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const answer = new Promise<string>((done) => {
    const timer = setTimeout(() => { waiting.delete(nonce); done("noanswer"); }, 25_000);
    waiting.set(nonce, (s) => { clearTimeout(timer); waiting.delete(nonce); done(s); });
  });
  try {
    await api("POST", "/api/pc/command", { to: pc.device, blob: sealJson({ t: "start", id: game, to: pc.device, at: Date.now(), nonce }, myKey(), pub) });
  } catch (e) {
    waiting.get(nonce)?.((e as { code?: string }).code ?? "error");
  }
  return answer;
}

export async function friendTrophies(friend: string): Promise<Trophies | null> {
  const r = await api("GET", "/api/trophies/" + friend);
  // a device the friend linked after this page loaded
  if ((r.trophies as { device: string }[]).some((x) => !friendOf(friend)?.devices.some((d) => d.id === x.device))) await refreshFriends();
  for (const x of r.trophies as { device: string; blob: string }[]) {
    const pub = friendOf(friend)?.devices.find((d) => d.id === x.device)?.pub;
    if (!pub) continue;
    try {
      const data = openJson<Trophies & { t: string }>(x.blob, myKey(), pub);
      if (data.t === "trophies" && Array.isArray(data.latest) && Array.isArray(data.showcase)) return data;
    } catch { /* not for this key */ }
  }
  return null;
}

export const loadExtras = () => Promise.all([loadMutes(), loadBlocks(), loadPcs()]).catch(() => {});

onQuiet(isMuted);
onPush((m) => {
  if (m.type === "mutes") loadMutes().catch(() => {});
  else if (m.type === "friends") loadBlocks().catch(() => {});
  else if (m.type === "pc" || (m.type === "presence" && m.user === app.user?.id)) loadPcs().catch(() => {});
  else if (m.type === "pc-result" && m.toDevice === app.deviceId) {
    const pub = pubOfOwn(m.fromDevice);
    if (!pub) return;
    try {
      const r = openJson<{ t: string; nonce: string; status: string }>(m.blob, myKey(), pub);
      if (r.t === "result") waiting.get(r.nonce)?.(String(r.status));
    } catch { /* not a result for us */ }
  }
});
