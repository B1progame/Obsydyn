// A dare: a few words and the course that was flown. The course travels as a plain address at the end of
// the message, so older apps still show something that works; here it becomes a card.
import { tx } from "../i18n.svelte";

export type DareGame = "flow" | "orbit" | "pendel" | "jet";
export interface Dare { game: DareGame; seed: string }

/** German, English. {n} the points, {game} the name. */
export const WORDS: readonly (readonly [string, string])[] = [
  ["Ich habe {n} Punkte in {game}. Schaffst du mehr?", "I got {n} points in {game}. Can you beat that?"],
  ["{game}: {n} Punkte. Jetzt du!", "{game}: {n} points. Your turn!"],
  ["Gerade {n} Punkte in {game} geholt. Traust du dich?", "Just got {n} points in {game}. Do you dare?"],
  ["Schlag mal meine {n} Punkte in {game}.", "Try to beat my {n} points in {game}."],
  ["{n} Punkte in {game}! Wie weit kommst du?", "{n} points in {game}! How far do you get?"],
];

/** a race is measured in time: {n} the time, {game} the name. */
export const TIME_WORDS: readonly (readonly [string, string])[] = [
  ["Meine Zeit in {game}: {n}. Schaffst du es schneller?", "My time in {game}: {n}. Can you go faster?"],
  ["{game} in {n}. Jetzt du!", "{game} in {n}. Your turn!"],
  ["Schlag mal meine {n} in {game}.", "Try to beat my {n} in {game}."],
];

const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = (w: string) => new RegExp("^" + plain(w).replace("\\{n\\}", "[\\d.,:\\s]+").replace("\\{game\\}", ".{2,20}") + "$");
/** words this page wrote itself, which a newer run may replace */
export const isDare = (text: string) => [...WORDS, ...TIME_WORDS].some(([de, en]) => [de, en, tx(de, en)].some((w) => pattern(w).test(text.trim())));

let turn = Math.floor(Math.random() * WORDS.length);
/** never the same sentence twice in a row */
export function dareWords(lang: string, game: string, points: number | string): string {
  // a string is a time, worded as one
  const all = typeof points === "string" ? TIME_WORDS : WORDS;
  turn = (turn + 1) % all.length;
  const w = all[turn % all.length];
  return (lang === "de" ? w[0] : lang === "en" ? w[1] : tx(...w)).replace("{n}", points.toLocaleString(lang)).replace("{game}", game);
}

export const darePath = (d: Dare) => "#/play/" + d.game + (d.seed ? "-" + d.seed : "");

/** The words of a message without the game address at its end. Only addresses of this very site count. */
export function splitDare(body: string, origin: string): { text: string; dare?: Dare } {
  const m = /^([\s\S]*?)\s*(https?:\/\/\S+)$/.exec(body);
  const to = m && m[2].startsWith(origin + "/#") ? /^\/#\/play\/(flow|orbit|pendel|jet)(?:-(\d{1,10}))?$/.exec(m[2].slice(origin.length)) : null;
  return m && to ? { text: m[1], dare: { game: to[1] as DareGame, seed: to[2] ?? "" } } : { text: body };
}
