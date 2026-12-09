import type { Game, Scene, Source } from './types'

type P = [string, string, string, string]
type D = {
  k: string; t: string; sub: string; src: Source; scene: Scene; pal: P; page?: Game['page']
  secs: number; last: string; guest?: boolean | null; coop?: boolean; news?: string; owner?: number
}

const L: D[] = [
  { k: 'hollow', t: 'Hollow Skies', sub: 'Action adventure, Steam', src: 'steam', scene: 'aurora', pal: ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc'], secs: 133200, last: '2 hours ago', news: 'Patch 1.4 adds a new region and fixes flight stutter.' },
  { k: 'cobalt', t: 'Cobalt Run', sub: 'Racing, Epic Games', src: 'epic', scene: 'city', pal: ['#04121f', '#0b3a66', '#22d3ee', '#fef08a'], secs: 54000, last: 'Yesterday', guest: true, coop: true },
  { k: 'ember', t: 'Ember Court', sub: 'Roguelike, Epic Games', src: 'epic', scene: 'forest', pal: ['#120804', '#5a1d0a', '#fb923c', '#fde68a'], secs: 29400, last: '3 days ago', guest: false },
  { k: 'lantern', t: 'Lantern Deep', sub: 'Exploration, Steam', src: 'steam', scene: 'ocean', pal: ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1'], secs: 72000, last: 'Last week' },
  { k: 'drift', t: 'Drift Atlas', sub: 'Open world, GOG', src: 'gog', scene: 'dunes', pal: ['#150a05', '#6b3410', '#f59e0b', '#fde68a'], secs: 18000, last: 'Last week' },
  { k: 'nine', t: 'Nine Rivers', sub: 'Strategy, Steam', src: 'steam', scene: 'peaks', pal: ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], secs: 96000, last: '2 weeks ago' },
  { k: 'better', t: 'Better Adventures', sub: 'Minecraft Java, Modrinth pack', src: 'minecraft_java', scene: 'blocks', pal: ['#07140c', '#14532d', '#4ade80', '#bbf7d0'], page: 'minecraft', secs: 360000, last: 'Today', news: '12 mod updates are ready to install.' },
  { k: 'vanilla', t: 'Vanilla 1.21.4', sub: 'Minecraft Java, no mods', src: 'minecraft_java', scene: 'blocks', pal: ['#07121a', '#1d4e6b', '#7dd3fc', '#e0f2fe'], page: 'minecraft', secs: 756000, last: '3 months ago' },
  { k: 'lunar', t: 'Lunar Client 1.21', sub: 'Minecraft Java through Lunar', src: 'minecraft_java', scene: 'blocks', pal: ['#060a18', '#1b2a6b', '#60a5fa', '#dbeafe'], page: 'minecraft', secs: 302400, last: 'Yesterday' },
  { k: 'bedrock', t: 'Minecraft Bedrock', sub: 'Bedrock Edition', src: 'minecraft_bedrock', scene: 'blocks', pal: ['#0a1408', '#2f4d1a', '#a3e635', '#ecfccb'], page: 'minecraft', secs: 90000, last: '2 weeks ago', coop: true, guest: true },
  { k: 'zelda64', t: 'Zelda 64: Recompiled', sub: 'Majora\'s Mask PC port', src: 'recomp', scene: 'forest', pal: ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], page: 'recomp', secs: 40000, last: 'Yesterday' },
  { k: 'soh', t: 'Ship of Harkinian', sub: 'Ocarina of Time PC port', src: 'recomp', scene: 'peaks', pal: ['#07100a', '#1f4d36', '#34d399', '#d1fae5'], page: 'recomp', secs: 66000, last: 'A month ago' },
  { k: '2ship', t: '2 Ship 2 Harkinian', sub: 'Majora\'s Mask PC port', src: 'recomp', scene: 'forest', pal: ['#0c0618', '#3b1a66', '#c084fc', '#f3e8ff'], page: 'recomp', secs: 39600, last: '3 weeks ago' },
  { k: 'starship', t: 'Starship', sub: 'Star Fox 64 PC port', src: 'recomp', scene: 'space', pal: ['#03050f', '#10256b', '#38bdf8', '#fde68a'], page: 'recomp', secs: 21600, last: '2 weeks ago' },
  { k: 'sm64', t: 'Super Mario 64 PC', sub: 'SM64 PC port', src: 'recomp', scene: 'peaks', pal: ['#06101c', '#1d4ed8', '#f87171', '#fde68a'], page: 'recomp', secs: 28800, last: 'A month ago' },
  { k: 'spaghetti', t: 'Spaghetti Kart', sub: 'Mario Kart 64 PC port', src: 'recomp', scene: 'city', pal: ['#0a0a14', '#4a1d6b', '#fb923c', '#fde047'], page: 'recomp', secs: 18000, last: '2 months ago', coop: true, guest: true },
  { k: 'sunken', t: 'Sunken Kingdom', sub: 'GameCube, Dolphin', src: 'emulator', scene: 'ocean', pal: ['#04101f', '#0b3a73', '#38bdf8', '#fde68a'], page: 'emulator', secs: 111600, last: '2 weeks ago' },
  { k: 'courier', t: 'Midnight Courier', sub: 'PlayStation 2, PCSX2', src: 'emulator', scene: 'city', pal: ['#07060f', '#2b1250', '#a78bfa', '#f9a8d4'], page: 'emulator', secs: 93600, last: '2 months ago' },
  { k: 'pocket', t: 'Pocket Tactics', sub: 'PSP, PPSSPP', src: 'emulator', scene: 'forest', pal: ['#070e12', '#173b4d', '#5eead4', '#f0fdfa'], page: 'emulator', secs: 158400, last: '2 months ago' },
  { k: 'starfall', t: 'Starfall Racers', sub: 'Wii, Dolphin', src: 'emulator', scene: 'space', pal: ['#02050f', '#0f2a66', '#38bdf8', '#fef08a'], page: 'emulator', secs: 43200, last: '2 months ago', coop: true, guest: true },
  { k: 'pixel', t: 'Pixel Dungeon Deluxe', sub: 'Super NES, RetroArch', src: 'emulator', scene: 'peaks', pal: ['#0a0a12', '#262a5c', '#f59e0b', '#fde68a'], page: 'emulator', secs: 68400, last: '4 months ago' },
  { k: 'turbo', t: 'Turbo Kart 64', sub: 'Nintendo 64, RetroArch', src: 'emulator', scene: 'city', pal: ['#0c0414', '#3b0f4a', '#34d399', '#fde047'], page: 'emulator', secs: 39600, last: '4 months ago', coop: true, guest: true },
]

export function demoGames(): Game[] {
  return L.map((d, i) => ({
    id: `demo:${d.k}`,
    title: d.t,
    source: d.src,
    exe: null,
    args: [],
    native_id: null,
    owner: d.owner ?? null,
    share: 'always_allow',
    installed: true,
    sub: d.sub,
    palette: d.pal,
    scene: d.scene,
    seed: 11 + i * 37,
    page: d.page ?? 'standard',
    secs: d.secs,
    lastPlayed: d.last,
    guestFriendly: d.guest ?? null,
    coop: d.coop ?? false,
    news: d.news,
  }))
}
