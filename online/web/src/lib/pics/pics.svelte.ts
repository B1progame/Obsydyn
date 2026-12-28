// The real pictures of my own games, ready to show. Nothing is ever loaded from a store or anybody else:
// they come from my own PC, sealed, through my own server.
import { api } from "../api";
import { openJson } from "../crypto";
import { app, myKey } from "../state.svelte";
import { collect, nameKey, type Wire } from "./sync";
import { idbKept, memoryKept } from "./store";
import type { Index } from "./pack";
import { messagePic } from "../media/payload";

export const pics = $state({ byId: {} as Record<string, string>, byName: {} as Record<string, string> });

const kept = typeof indexedDB === "undefined" ? memoryKept() : idbKept();
/** object URLs by pack and game: a pack never changes, so its pictures keep their address */
const made = new Map<string, string>();
/** raised on sign-out: what is still on its way is thrown away */
let epoch = 0;
let chain: Promise<unknown> = Promise.resolve();
let fromDisk = false;

const wire: Wire = {
  sets: async () => (await api("GET", "/api/pc/pics")).sets,
  pack: async (device, id) => {
    const res = await fetch(`/api/pc/pics/pack/${device}/${id}`, { credentials: "same-origin" });
    if (!res.ok) throw new Error("no_pack");
    return new Uint8Array(await res.arrayBuffer());
  },
  pubOf: (device) => app.devices.find((d) => d.id === device && d.approved !== 0)?.pub,
  openList: (blob, pub) => openJson<Index>(blob, myKey(), pub),
};

function release() {
  for (const url of made.values()) URL.revokeObjectURL(url);
  made.clear();
  pics.byId = {};
  pics.byName = {};
}

async function run(online: boolean) {
  const user = app.user?.id, at = epoch;
  if (!user || !myKey() || app.demo) return;
  const packs = await collect(user, kept, wire, online);
  if (at !== epoch) return;
  const byId: Record<string, string> = {}, byName: Record<string, string> = {};
  const alive = new Set<string>();
  for (const [pack, list] of packs) {
    for (const p of list) {
      const key = pack + "\0" + p.id;
      let url = made.get(key);
      if (!url) made.set(key, (url = URL.createObjectURL(new Blob([p.jpeg.slice()], { type: "image/jpeg" }))));
      alive.add(key);
      byId[p.id] = url;
      byName[nameKey(p.title)] = url;
    }
  }
  pics.byId = byId;
  pics.byName = byName;
  // only after the new ones are in place
  setTimeout(() => {
    for (const [key, url] of made) if (at === epoch && !alive.has(key)) { URL.revokeObjectURL(url); made.delete(key); }
  }, 500);
}

const queue = (online: boolean) => (chain = chain.then(() => run(online)).catch(() => {}));

/** what is kept here first: it shows at once, also without a connection */
function start() {
  if (fromDisk || !app.user || !myKey() || app.demo) return false;
  fromDisk = true;
  void queue(false);
  return true;
}

/** shows what is kept, then asks the server once */
export function ensurePics() {
  if (start()) void queue(true);
}

/** my PC said something changed */
export function refreshPics() {
  start();
  return queue(true);
}

/** signed out: nothing stays on screen; `wipe` also empties the store */
export function dropPics(wipe = false) {
  epoch++;
  fromDisk = false;
  release();
  if (wipe) void kept.clear().catch(() => {});
}

/** my own picture of a game, small enough to travel inside a message; "" when there is none */
export async function messagePicture(name: string): Promise<string> {
  const url = pics.byName[nameKey(name)];
  if (!url) return "";
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 144;
    canvas.getContext("2d")!.drawImage(img, 0, 0, 96, 144);
    return messagePic(canvas.toDataURL("image/jpeg", 0.6).split(",")[1]) ?? "";
  } catch {
    return "";
  }
}
