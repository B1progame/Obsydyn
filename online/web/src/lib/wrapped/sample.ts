// A full year with made-up figures, for demo mode and the tests. Shaped exactly like what a PC sends.
export function sampleWrapped(year = new Date().getFullYear()) {
  const h = 3600;
  return [
    {
      y: year, kind: "dated", since: 0, secs: 486 * h, sessions: 342, days: 211, peak: 20,
      months: [2100, 1700, 2400, 1900, 1500, 1300, 2600, 3400, 2200, 2700, 3100, 4260],
      weekdays: [2900, 2600, 3300, 3000, 4800, 6900, 5660],
      parts: [2400, 6200, 17100, 3460],
      top: [["Hollow Knight: Silksong", 142], ["Minecraft", 118], ["Rocket League", 76], ["Stardew Valley", 54], ["Celeste", 31]].map(([name, n]) => ({ name, secs: (n as number) * h })),
      longest: { name: "Hollow Knight: Silksong", secs: 6 * h + 1500, at: Date.UTC(year, 7, 16, 14) },
      ach: { n: 127, rare: { game: "Celeste", name: "Farewell", pct: 3.2 } },
      prev: { y: year - 1, secs: 402 * h },
    },
    {
      y: year - 1, kind: "dated", since: 0, secs: 402 * h, sessions: 280, days: 176, peak: 21,
      months: [1500, 1300, 1800, 2000, 1400, 1600, 2300, 2500, 1900, 2100, 2600, 3120],
      weekdays: [2500, 2400, 2700, 2800, 3900, 5400, 4420],
      parts: [1800, 5100, 14000, 3220],
      top: [["Minecraft", 151], ["Portal 2", 62], ["Rocket League", 58]].map(([name, n]) => ({ name, secs: (n as number) * h })),
      longest: { name: "Minecraft", secs: 5 * h, at: Date.UTC(year - 1, 0, 3, 12) },
      ach: { n: 63 },
    },
  ];
}
