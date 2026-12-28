// Sample family reports with synthetic numbers, used by demo mode and by the local test seeding.
import type { DayReport, StoreInfo, Wrapped } from "./parents.svelte";

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const GAMES = ["Minecraft", "Rocket League", "Hollow Knight", "Celeste", "Stardew Valley", "Hades"];
const APPS = ["Obsydyn", "YouTube", "Spotify", "Discord", "Firefox", "Steam"];
const ACH = ["First steps", "Night owl", "Collector", "Speedrunner", "Explorer", "Perfect run"];

export function sampleReports(seed = 7, today = new Date()): { kind: "day" | "wrapped" | "store"; key: string; data: DayReport | Wrapped | StoreInfo }[] {
  const out: ReturnType<typeof sampleReports> = [];
  const rand = rng(seed);
  for (let i = 0; i < 35; i++) {
    const d = new Date(today); d.setUTCDate(d.getUTCDate() - i);
    const day = d.toISOString().slice(0, 10);
    const weekend = [0, 6].includes(d.getUTCDay());
    const items = GAMES.slice(0, 4).map((name, k) => ({ id: "g" + k, name, seconds: Math.round(rand() * (weekend ? 5400 : 2400) * (k === 0 ? 1.4 : 0.7)), sessions: 1 + Math.floor(rand() * 3) }));
    const gs = items.reduce((a, b) => a + b.seconds, 0);
    const apps = APPS.slice(0, 5).map((name) => ({ name, seconds: Math.round(rand() * 2400) + (name === "Obsydyn" ? gs : 0) }));
    const achievements = rand() > 0.7 || i === 1 ? [{ game: GAMES[Math.floor(rand() * 4)], name: ACH[Math.floor(rand() * ACH.length)], at: day + "T17:" + String(10 + Math.floor(rand() * 49)) + ":00Z" }] : [];
    out.push({ kind: "day", key: day, data: { v: 1, day, games: { seconds: gs, items }, apps: { seconds: apps.reduce((a, b) => a + b.seconds, 0), items: apps }, achievements, limitSeconds: weekend ? 10800 : 7200 } });
  }
  out.push({ kind: "wrapped", key: String(today.getUTCFullYear()), data: {
    v: 1, year: today.getUTCFullYear(), gamesSeconds: 612 * 3600, appsSeconds: 1480 * 3600, achievements: 94, longestSessionSeconds: 5 * 3600 + 20 * 60,
    busiestDay: "Saturday", topGames: GAMES.slice(0, 5).map((name, i) => ({ name, seconds: (240 - i * 40) * 3600 })),
  } });
  out.push({ kind: "store", key: "current", data: {
    v: 1, updatedAt: today.toISOString(),
    library: GAMES.map((name, i) => ({ id: "g" + i, name, source: i % 2 ? "Steam" : "Epic", installed: i < 4 })),
    wishlist: [{ name: "Terraria" }, { name: "Dave the Diver" }],
    requests: [{ name: "Terraria", at: today.toISOString() }],
  } });
  return out;
}
