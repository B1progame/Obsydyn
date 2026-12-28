// Types of the mod manager, the performance history, the LAN party and the handheld levels (Rust: modmgr.rs,
// perfhist.rs, lanparty.rs, handheld.rs), and the pretend answers the browser preview gives for them.
export type ModItem = { id: string; name: string; version: string; source: 'file' | 'modrinth' | 'thunderstore'; url: string; added: number; enabled: boolean; files: string[]; size: number }
export type ModsView = { folder: string; refused: string; running: boolean; mods: ModItem[]; profiles: Record<string, string[]>; active: string }
export type ModFound = { slug: string; title: string; text: string; downloads: number; url: string; icon: string }

export type PerfSample = { t: number; fps?: number | null; cpu?: number | null; gpu?: number | null; cpu_t?: number | null; gpu_t?: number | null; bat?: number | null }
export type PerfSummary = { avg_fps: number | null; low_fps: number | null; avg_cpu: number | null; avg_gpu: number | null; max_cpu_t: number | null; max_gpu_t: number | null; stutters: number; hot_secs: number; bat_used: number | null }
export type PerfSession = { start: number; secs: number; points: PerfSample[]; sum: PerfSummary }
export type PerfHistory = { sessions: PerfSession[]; on: boolean; now: boolean; fps_tool: boolean; left_min: number | null }

export type LanHosting = { game: string; note: string; port: number }
export type LanInvite = { from: string; game: string; note: string; addr: string; port: number; at: number }
export type LanPeer = { name: string; addr: string; port: number; games: number; common: string[]; hosting: LanHosting | null }
export type LanState = { on: boolean; name: string; ip: string; hosting: LanHosting | null; invites: LanInvite[] }
export type LanServer = { path: string; name: string }

export type HandLevel = { id: 'saver' | 'balanced' | 'performance'; watts: [number, number] }

// ---------------------------------------------------------------- the browser preview

const sample = (i: number, n: number, base: number, dips: number[]): PerfSample => {
  const t = i * 15
  const dip = dips.includes(i)
  const wave = Math.sin(i / 9) * 4
  return { t, fps: Math.round((dip ? base * 0.35 : base + wave + Math.sin(i * 2.3) * 2) * 10) / 10, cpu: Math.round(38 + Math.sin(i / 7) * 12 + (i / n) * 14), gpu: Math.round(72 + Math.sin(i / 11) * 10), cpu_t: Math.round(58 + (i / n) * 28 + Math.sin(i / 5) * 3), gpu_t: Math.round(62 + (i / n) * 20 + Math.sin(i / 6) * 2), bat: Math.max(20, 96 - Math.round((i / n) * 24)) }
}
const session = (days: number, base: number, dips: number[], n = 80): PerfSession => {
  const points = Array.from({ length: n }, (_, i) => sample(i, n, base, dips))
  const f = points.map(p => p.fps ?? 0)
  const sorted = [...f].sort((a, b) => a - b)
  const med = sorted[Math.floor(sorted.length / 2)]
  let inside = false, stutters = 0
  for (const x of f) { const low = x < med * 0.6; if (low && !inside) stutters++; inside = low }
  const hot = points.filter(p => (p.cpu_t ?? 0) >= 90 || (p.gpu_t ?? 0) >= 85).length * 15
  const avg = (v: number[]) => Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10
  return { start: Math.floor(Date.now() / 1000) - days * 86400 - 4000, secs: n * 15, points, sum: { avg_fps: avg(f), low_fps: sorted[0], avg_cpu: avg(points.map(p => p.cpu ?? 0)), avg_gpu: avg(points.map(p => p.gpu ?? 0)), max_cpu_t: Math.max(...points.map(p => p.cpu_t ?? 0)), max_gpu_t: Math.max(...points.map(p => p.gpu_t ?? 0)), stutters, hot_secs: hot, bat_used: 24 } }
}

let mods: ModsView = {
  folder: 'C:/Games/Example', refused: '', running: false, active: 'Cozy',
  mods: [
    { id: 'sodium', name: 'Sodium', version: '0.6.1', source: 'modrinth', url: 'https://modrinth.com/mod/sodium', added: 1, enabled: true, files: ['mods/sodium.jar'], size: 1_200_000 },
    { id: 'betterlight', name: 'Better Lighting', version: '2.0', source: 'thunderstore', url: '', added: 2, enabled: true, files: ['BepInEx/plugins/Better Lighting/light.dll'], size: 340_000 },
    { id: 'hdtextures', name: 'HD Textures', version: '', source: 'file', url: '', added: 3, enabled: false, files: ['mods/HD Textures/a.pak', 'mods/HD Textures/b.pak'], size: 84_000_000 },
  ],
  profiles: { Cozy: ['sodium', 'betterlight'], Vanilla: [], Pretty: ['sodium', 'betterlight', 'hdtextures'] },
}
let lan: LanState = { on: false, name: 'LIVINGROOM-PC', ip: '192.168.1.24', hosting: null, invites: [] }
let hist: PerfSession[] = [session(0, 58, [20, 44, 45]), session(2, 61, [12], 70), session(5, 47, [8, 9, 30, 60, 61], 90)]

export const W3A_CMDS = new Set(['mods_state', 'mods_add', 'mods_set', 'mods_remove', 'mods_profile', 'mods_search', 'perf_history', 'perf_history_clear', 'lan_state', 'lan_set', 'lan_scan', 'lan_host', 'lan_invite', 'lan_invite_clear', 'lan_servers', 'lan_server_start', 'handheld_levels'])

export function w3aMock(cmd: string, a: Record<string, any>): unknown {
  switch (cmd) {
    case 'mods_state': return mods
    case 'mods_add': {
      const name = String(a.source).split(/[\\/]/).pop()?.replace(/\.\w+$/, '') || 'New mod'
      mods = { ...mods, mods: [...mods.mods, { id: name.toLowerCase().replace(/\W/g, ''), name, version: '', source: 'file', url: '', added: Date.now(), enabled: false, files: ['mods/' + name + '.jar'], size: 500_000 }] }
      return mods
    }
    case 'mods_set': mods = { ...mods, mods: mods.mods.map(m => (m.id === a.id ? { ...m, enabled: !!a.on } : m)) }; return mods
    case 'mods_remove': mods = { ...mods, mods: mods.mods.filter(m => m.id !== a.id) }; return mods
    case 'mods_profile': {
      const p = { ...mods.profiles }
      if (a.what === 'save') { p[a.name] = mods.mods.filter(m => m.enabled).map(m => m.id); mods = { ...mods, profiles: p, active: a.name } }
      else if (a.what === 'apply') mods = { ...mods, active: a.name, mods: mods.mods.map(m => ({ ...m, enabled: (p[a.name] ?? []).includes(m.id) })) }
      else { delete p[a.name]; mods = { ...mods, profiles: p, active: mods.active === a.name ? '' : mods.active } }
      return mods
    }
    case 'mods_search': return [
      { slug: 'sodium', title: 'Sodium', text: 'A modern rendering engine for faster frames', downloads: 41_000_000, url: 'https://modrinth.com/mod/sodium', icon: '' },
      { slug: 'lithium', title: 'Lithium', text: 'Game logic and server optimizations', downloads: 28_000_000, url: 'https://modrinth.com/mod/lithium', icon: '' },
    ] satisfies ModFound[]
    case 'perf_history': return { sessions: hist, on: true, now: false, fps_tool: true, left_min: 190 } satisfies PerfHistory
    case 'perf_history_clear': hist = []; return undefined
    case 'lan_state': return lan
    case 'lan_set': lan = { ...lan, on: !!a.on, hosting: a.on ? lan.hosting : null }; return lan
    case 'lan_scan': return [
      { name: 'BEDROOM-PC', addr: '192.168.1.31', port: 50211, games: 64, common: ['Minecraft', 'Rocket League', 'Hades', 'Portal 2'], hosting: { game: 'Minecraft', note: 'Survival, no mods', port: 25565 } },
      { name: 'STEAM-DECK', addr: '192.168.1.44', port: 50340, games: 21, common: ['Hades', 'Portal 2'], hosting: null },
      { name: 'OFFICE-LAPTOP', addr: '192.168.1.52', port: 50127, games: 9, common: [], hosting: null },
    ] satisfies LanPeer[]
    case 'lan_host': lan = { ...lan, hosting: a.game ? { game: a.game, note: a.note, port: a.port } : null }; return lan
    case 'lan_invite': return undefined
    case 'lan_invite_clear': lan = { ...lan, invites: [] }; return lan
    case 'lan_servers': return [{ path: 'C:/Games/Example/server/dedicated_server.exe', name: 'dedicated_server.exe' }] satisfies LanServer[]
    case 'lan_server_start': return undefined
    case 'handheld_levels': return a.model ? [{ id: 'saver', watts: [4, 7] }, { id: 'balanced', watts: [8, 11] }, { id: 'performance', watts: [12, 15] }] satisfies HandLevel[] : []
  }
  return undefined
}
