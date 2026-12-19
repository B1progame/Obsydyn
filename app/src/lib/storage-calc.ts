import type { DriveInfo, GameSize, StoragePart } from './api'

export const gb = (b: number) => (b >= 1e9 ? (b >= 1e11 ? Math.round(b / 1e9) : (b / 1e9).toFixed(1)) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB')

/** What a drive holds: the games' own folders (each folder once, even when two games share it), the rest, and the free space. */
export function driveUse(d: DriveInfo, games: GameSize[]) {
  const used = Math.max(0, d.total - d.free)
  let g = 0
  let partial = false
  for (const x of games) for (const p of x.parts) if (p.counted && p.drive === d.mount && p.bytes) { g += p.bytes; if (p.partial) partial = true }
  g = Math.min(g, used)
  return { games: g, rest: used - g, free: d.free, partial }
}

export const KIND_ORDER: StoragePart['kind'][] = ['program', 'instances', 'worlds', 'mods', 'saves', 'workshop', 'data', 'cache']
export const KIND_LABEL: Record<StoragePart['kind'], string> = { program: 'Program', instances: 'Instances', worlds: 'Worlds', mods: 'Mods', saves: 'Saves', workshop: 'Workshop', data: 'Launcher data and other files', cache: 'Cache' }

export const partsByKind = (g: GameSize) => KIND_ORDER.map(k => ({ kind: k, parts: g.parts.filter(p => p.kind === k).sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1)) })).filter(x => x.parts.length)

export function ago(at: number, now = Date.now() / 1000) {
  const s = Math.max(0, now - at)
  if (!at) return ''
  if (s < 90) return 'just now'
  if (s < 5400) return Math.round(s / 60) + ' min'
  if (s < 129600) return Math.round(s / 3600) + ' h'
  return Math.round(s / 86400) + ' d'
}
