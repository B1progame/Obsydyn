// How the picker sorts the stickers, what else one may type to find one, and the ones used last on this device.
import { STICKERS, STICKER_IDS, isSticker, type StickerId } from "./ids";
import { tx } from "../i18n.svelte";

export const CATS: Record<"greet" | "feel" | "game" | "day", StickerId[]> = {
  greet: ["hi", "morning", "gn", "back", "online", "call", "birthday", "congrats"],
  feel: ["love", "thanks", "sorry", "lol", "wow", "sad", "angry", "tired", "facepalm", "thinking"],
  game: ["gg", "wp", "win", "playing", "onemore", "rage", "lag", "afk", "fire", "luck", "go"],
  day: ["yes", "no", "soon", "wait", "pizza", "coffee", "party"],
};

const MORE: Partial<Record<StickerId, string>> = {
  morning: "moin sonne sun", birthday: "geburtstag kuchen cake torte", love: "herz heart liebe", sorry: "entschuldigung", pizza: "essen food", coffee: "kaffee break pause",
  rage: "wut controller", afk: "weg away pause", sad: "weinen cry", angry: "wütend mad", tired: "schlafen sleep", playing: "zocken spielen controller", onemore: "runde round again nochmal",
  lag: "langsam slow ping", back: "zurück", online: "da wer there", party: "feier disco", luck: "kleeblatt glueck", wp: "faust fist stark nice", congrats: "gratuliere glueckwunsch",
  gn: "schlaf night", call: "anruf telefon phone", thinking: "denken idee idea", fire: "feuer hot",
};

export function findStickers(query: string): StickerId[] {
  const q = query.trim().toLowerCase();
  return STICKER_IDS.filter((id) => `${STICKERS[id].join(" ")} ${tx(...STICKERS[id])} ${MORE[id] ?? ""} ${id}`.toLowerCase().includes(q));
}

const KEY = "stickers.recent";
export function recent(): StickerId[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(isSticker).slice(0, 8) : [];
  } catch { return []; }
}
export function used(id: StickerId): void {
  try { localStorage.setItem(KEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8))); } catch { /* storage full or blocked: then nothing is remembered */ }
}
