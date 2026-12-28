import type { Scene } from './types'
export type Pal = [string, string, string, string]
export interface Card { id: string; title: string; sub: string; tag?: string; price?: string; was?: string; scene: Scene; pal: Pal; seed: number; store?: string; img?: string; small?: string; url?: string; when?: string }
const P: Pal[] = [
  ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#120804', '#5a1d0a', '#fb923c', '#fde68a'],
  ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc'], ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1'], ['#150a05', '#6b3410', '#f59e0b', '#fde68a'],
]
const c = (i: number, id: string, title: string, sub: string, scene: Scene, extra: Partial<Card> = {}): Card => ({ id, title, sub, scene, pal: P[i % P.length], seed: 7 + i * 13, ...extra })

/** A service card: its brand mark (LOGOS key) or, without one, the site's own icon; the card wears the brand's colours. */
export interface Service { id: string; name: string; sub: string; icon: string; url: string; pal: Pal; logo?: string; bg: [string, string]; ink?: string }
export const MEDIA: Service[] = [
  { id: 'yt', name: 'YouTube', sub: 'Normal website, with pointer and keyboard', icon: 'play', url: 'https://www.youtube.com/', pal: P[2], logo: 'youtube', bg: ['#ff1a1a', '#a50000'] },
  { id: 'yttv', name: 'YouTube TV', sub: 'TV view, works with a controller', icon: 'tv', url: 'https://www.youtube.com/tv', pal: P[2], logo: 'youtube', bg: ['#ff1a1a', '#a50000'] },
  { id: 'twitch', name: 'Twitch', sub: 'Live streams', icon: 'live', url: 'https://www.twitch.tv/', pal: P[3], logo: 'twitch', bg: ['#9146ff', '#4b1aa8'] },
  { id: 'nf', name: 'Netflix', sub: 'Films and series', icon: 'film', url: 'https://www.netflix.com/', pal: P[2], logo: 'netflix', bg: ['#2a2a2a', '#050505'], ink: '#e50914' },
  { id: 'disney', name: 'Disney+', sub: 'Films and series', icon: 'film', url: 'https://www.disneyplus.com/', pal: P[0], bg: ['#0a6bd6', '#0b1745'] },
  { id: 'spotify', name: 'Spotify', sub: 'Web player', icon: 'note', url: 'https://open.spotify.com/', pal: P[1], logo: 'spotify', bg: ['#1f3d2a', '#0b0b0b'], ink: '#1ed760' },
  { id: 'kodi', name: 'Kodi', sub: 'Media center, download page', icon: 'tv', url: 'https://kodi.tv/download/', pal: P[4], logo: 'kodi', bg: ['#1fb8ee', '#0b5d80'] },
]

/** Sites full of free browser games. */
export const GAME_SITES: Service[] = [
  { id: 'poki', name: 'Poki', sub: 'Free web games', icon: 'pad', url: 'https://poki.com/', pal: P[1], bg: ['#16a4ff', '#0050b0'] },
  { id: 'crazy', name: 'CrazyGames', sub: 'Free web games', icon: 'pad', url: 'https://www.crazygames.com/', pal: P[3], bg: ['#7b5cff', '#2b178c'] },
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

/** Your support page (for example https://ko-fi.com/yourname). Empty: the Support row is hidden. */
export const SUPPORT_URL = (import.meta.env.VITE_SUPPORT_URL as string | undefined) ?? ''
