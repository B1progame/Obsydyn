import type { Scene } from './types'
export type Pal = [string, string, string, string]
export interface Card { id: string; title: string; sub: string; tag?: string; price?: string; was?: string; scene: Scene; pal: Pal; seed: number; store?: string; img?: string; url?: string; when?: string }
const P: Pal[] = [
  ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#120804', '#5a1d0a', '#fb923c', '#fde68a'],
  ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc'], ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1'], ['#150a05', '#6b3410', '#f59e0b', '#fde68a'],
]
const c = (i: number, id: string, title: string, sub: string, scene: Scene, extra: Partial<Card> = {}): Card => ({ id, title, sub, scene, pal: P[i % P.length], seed: 7 + i * 13, ...extra })

export const MODRINTH: Record<string, Card[]> = {
  Mods: [c(0, 'm1', 'Sodium', 'Faster rendering · 41M downloads', 'blocks'), c(1, 'm2', 'Iris Shaders', 'Shader loader · 18M', 'blocks'), c(2, 'm3', 'Lithium', 'Game logic tuning · 29M', 'blocks'), c(3, 'm4', 'Create', 'Machines and contraptions · 12M', 'blocks'), c(4, 'm5', 'Xaero Minimap', 'Maps · 9M', 'blocks'), c(5, 'm6', 'Distant Horizons', 'Long view distance · 7M', 'blocks')],
  Modpacks: [c(1, 'p1', 'Better Adventure', 'Exploration · 180 mods', 'forest'), c(2, 'p2', 'Cobblemon Plus', 'Creature catching', 'dunes'), c(3, 'p3', 'Tech Frontier', 'Automation · 240 mods', 'city'), c(0, 'p4', 'Vanilla Plus', 'Light and fast · 40 mods', 'peaks')],
  Shaders: [c(4, 's1', 'Complementary', 'Balanced look', 'ocean'), c(3, 's2', 'BSL', 'Soft light', 'aurora'), c(2, 's3', 'Photon', 'Cinematic', 'dunes')],
  'Resource packs': [c(1, 'r1', 'Faithful 32x', 'Classic, sharper', 'blocks'), c(0, 'r2', 'Fresh Animations', 'Moving mobs', 'blocks'), c(5, 'r3', 'Soft Sound', 'Calmer audio', 'blocks')],
}

export const STORE_FEATURED: Card = c(3, 'f0', 'Starfall Frontier', 'Open-world space adventure from the Epic Games Store', 'space', { price: '29,99', was: '39,99', tag: '-25%', store: 'Epic' })
export const STORE: { name: string; items: Card[] }[] = [
  { name: 'On sale across stores', items: [
    c(0, 's1', 'Cobalt Run', 'Steam', 'city', { price: '9,99', was: '19,99', tag: '-50%', store: 'Steam' }),
    c(1, 's2', 'Hollow Pines', 'GOG', 'forest', { price: '14,49', was: '24,99', tag: '-42%', store: 'GOG' }),
    c(2, 's3', 'Dune Courier', 'Epic Games', 'dunes', { price: '12,99', was: '17,99', tag: '-28%', store: 'Epic' }),
    c(4, 's4', 'Tidewalker', 'Steam', 'ocean', { price: '7,49', was: '14,99', tag: '-50%', store: 'Steam' }),
    c(5, 's5', 'Ember Court', 'Steam', 'peaks', { price: '19,99', was: '29,99', tag: '-33%', store: 'Steam' }),
  ] },
  { name: 'New and upcoming', items: [
    c(3, 'n1', 'Night Cartographer', 'Coming 14 Jan', 'aurora', { price: '24,99', tag: 'Soon', store: 'Steam' }),
    c(0, 'n2', 'Glasswork', 'New today', 'city', { price: '16,99', tag: 'New', store: 'GOG' }),
    c(1, 'n3', 'Moss and Lantern', 'New this week', 'forest', { price: '11,99', tag: 'New', store: 'Epic' }),
    c(4, 'n4', 'Orbit Keepers', 'Coming 2 Feb', 'space', { price: '34,99', tag: 'Soon', store: 'Steam' }),
  ] },
  { name: 'Free now', items: [
    c(2, 'g1', 'Ashen Roads', 'Free until Thursday', 'dunes', { price: 'Free', tag: 'Free', store: 'Epic' }),
    c(5, 'g2', 'Paper Harbor', 'Free to keep', 'ocean', { price: 'Free', tag: 'Free', store: 'Epic' }),
  ] },
]

export const MEDIA: { id: string; name: string; sub: string; kind: 'native' | 'web'; icon: string; installer?: string; pal: Pal }[] = [
  { id: 'yt', name: 'YouTube', sub: 'Web app, controller friendly', kind: 'web', icon: 'play', pal: P[2] },
  { id: 'twitch', name: 'Twitch', sub: 'Web app', kind: 'web', icon: 'media', pal: P[3] },
  { id: 'nf', name: 'Netflix', sub: 'Web app, needs a browser with DRM', kind: 'web', icon: 'media', pal: P[2] },
  { id: 'disney', name: 'Disney+', sub: 'Web app', kind: 'web', icon: 'media', pal: P[0] },
  { id: 'spotify', name: 'Spotify', sub: 'Native app available', kind: 'native', icon: 'note', installer: 'Install Spotify', pal: P[1] },
  { id: 'vlc', name: 'VLC', sub: 'Native video player', kind: 'native', icon: 'play', installer: 'Install VLC', pal: P[5] },
  { id: 'kodi', name: 'Kodi', sub: 'Native media center', kind: 'native', icon: 'media', installer: 'Install Kodi', pal: P[4] },
  { id: 'browser', name: 'Web browser', sub: 'Opens in a window', kind: 'native', icon: 'globe', installer: 'Install a browser', pal: P[0] },
]

/** Recomps and PC ports Obsydyn recognises. Each needs the player's own copy of the original game. */
// icon: the port project's own icon from its repository; without one the drawn wand stays
export const PORTS: { name: string; sys: string; need: string; pal: Pal; icon?: string }[] = [
  { name: 'Zelda 64: Recompiled', sys: "Majora's Mask, Nintendo 64", need: 'needs your own Majora\'s Mask ROM', pal: P[3], icon: 'https://raw.githubusercontent.com/Zelda64Recomp/Zelda64Recomp/dev/icons/512.png' },
  { name: 'Ship of Harkinian', sys: 'Ocarina of Time, Nintendo 64', need: 'needs your own Ocarina of Time ROM', pal: P[1], icon: 'https://raw.githubusercontent.com/HarbourMasters/Shipwright/develop/soh/macosx/sohIcon.png' },
  { name: '2 Ship 2 Harkinian', sys: "Majora's Mask, Nintendo 64", need: 'needs your own Majora\'s Mask ROM', pal: P[0], icon: 'https://raw.githubusercontent.com/2ship2harkinian/2ship2harkinian/develop/mm/assets/custom/textures/icons/g2ShipIcon.png' },
  { name: 'Starship', sys: 'Star Fox 64, Nintendo 64', need: 'needs your own Star Fox 64 ROM', pal: P[0], icon: 'https://raw.githubusercontent.com/HarbourMasters/Starship/main/logo.png' },
  { name: 'Super Mario 64 PC', sys: 'Super Mario 64, Nintendo 64', need: 'needs your own Super Mario 64 ROM', pal: P[2] },
  { name: 'Spaghetti Kart', sys: 'Mario Kart 64, Nintendo 64', need: 'needs your own Mario Kart 64 ROM', pal: P[4], icon: 'https://raw.githubusercontent.com/HarbourMasters/SpaghettiKart/main/icon.png' },
  { name: 'Unleashed Recompiled', sys: 'Sonic Unleashed, Xbox 360', need: 'needs your own Xbox 360 copy of Sonic Unleashed', pal: P[5] },
  { name: 'Perfect Dark', sys: 'Perfect Dark, Nintendo 64', need: 'needs your own Perfect Dark ROM', pal: P[2], icon: 'https://raw.githubusercontent.com/perfect-dark-pc-port/perfect_dark/port/dist/linux/io.github.perfect_dark_pc_port.perfect_dark.png' },
]

export const SYSTEMS = [
  { id: 'nes', name: 'NES', sub: 'Mesen', pal: P[2] }, { id: 'snes', name: 'SNES', sub: 'bsnes', pal: P[3] }, { id: 'n64', name: 'Nintendo 64', sub: 'Mupen64Plus', pal: P[0] },
  { id: 'gb', name: 'Game Boy and Color', sub: 'SameBoy', pal: P[1] }, { id: 'gba', name: 'Game Boy Advance', sub: 'mGBA', pal: P[3] }, { id: 'ps1', name: 'PlayStation', sub: 'DuckStation', pal: P[0] },
  { id: 'ps2', name: 'PlayStation 2', sub: 'PCSX2', pal: P[4] }, { id: 'psp', name: 'PSP', sub: 'PPSSPP', pal: P[5] }, { id: 'gc', name: 'GameCube and Wii', sub: 'Dolphin', pal: P[3] },
  { id: 'nds', name: 'Nintendo DS', sub: 'melonDS', pal: P[2] }, { id: 'md', name: 'Mega Drive', sub: 'BlastEm', pal: P[0] }, { id: 'arcade', name: 'Arcade', sub: 'MAME', pal: P[5] },
]
