// The browser preview's pretend saves, backups and cloud folder (the real ones live in savex.rs).
import type { SaveInfo, CloudInfo, SaveFacts } from './api'

const H = 3_600_000
const mb = (n: number) => Math.round(n * 1_048_576)
const back = new Map<string, { path: string; at_ms: number; bytes: number; files: number }[]>()
const cloud = { dir: '', on: new Set<string>(), conflict: new Set<string>(), synced: new Set<string>() }
const FOLDERS: Record<string, [string, number, number]> = {
  'steam:1145360': ['C:/Users/Player/Saved Games/Hades', 14, mb(6.2)],
  'steam:1245620': ['C:/Users/Player/AppData/Roaming/EldenRing', 3, mb(28)],
  'steam:1091500': ['C:/Users/Player/Documents/CD Projekt Red/Cyberpunk 2077', 41, mb(112)],
  'steam:413150': ['C:/Users/Player/AppData/Local/ConcernedApe/Stardew Valley/Saves', 22, mb(3.4)],
  'steam:105600': ['C:/Users/Player/Documents/My Games/Terraria', 9, mb(1.1)],
}

function seed(game: string) {
  if (!back.has(game)) back.set(game, FOLDERS[game] ? [3, 2, 1].map((n, i) => ({ path: `mock/${game}/b${n}`, at_ms: Date.now() - (i * 26 + 3) * H, bytes: FOLDERS[game][2] - i * 40_000, files: FOLDERS[game][1] })) : [])
  return back.get(game)!
}

export function mockInfo(game: string): SaveInfo | null {
  const f = FOLDERS[game]
  const b = seed(game)
  if (!f && !b.length) return null
  const plan = !cloud.dir ? 'none' : !cloud.on.has(game) ? (cloud.synced.has(game) ? 'same' : 'upload') : cloud.conflict.has(game) ? 'conflict' : cloud.synced.has(game) ? 'same' : 'upload'
  return {
    game, folder: f?.[0] ?? null, verdict: 'ok', live_files: f?.[1] ?? 0, live_bytes: f?.[2] ?? 0, live_ms: Date.now() - 40 * 60_000, backups: [...b], backup_bytes: b.reduce((n, x) => n + x.bytes, 0),
    cloud: { on: cloud.on.has(game), plan, cloud_device: cloud.synced.has(game) || cloud.conflict.has(game) ? 'LIVING-ROOM-PC' : '', cloud_at: cloud.synced.has(game) || cloud.conflict.has(game) ? Date.now() - 5 * H : 0, cloud_files: f?.[1] ?? 0, cloud_bytes: f?.[2] ?? 0, has_previous: false },
  }
}
export function mockOverview(games: string[]): SaveInfo[] { return games.map(mockInfo).filter((x): x is SaveInfo => !!x) }
export function mockBackup(game: string) { const b = seed(game); const f = FOLDERS[game]; b.unshift({ path: `mock/${game}/n${Date.now()}`, at_ms: Date.now(), bytes: f?.[2] ?? 0, files: f?.[1] ?? 0 }) }
export function mockRestore(game: string) { mockBackup(game) }
export function mockDelete(game: string, path: string) { back.set(game, seed(game).filter(x => x.path !== path)) }
export function mockPrune(game: string, keep: number) { const b = seed(game); const n = Math.max(0, b.length - keep); back.set(game, b.slice(0, keep)); return n }
export function mockCloudInfo(): CloudInfo { return { dir: cloud.dir, provider: /onedrive/i.test(cloud.dir) ? 'OneDrive' : '', device: 'GAMING-PC', ok: !!cloud.dir } }
export function mockSetDir(dir: string): CloudInfo { cloud.dir = dir.trim(); if (!cloud.dir) { cloud.on.clear(); cloud.synced.clear() } return mockCloudInfo() }
export function mockEnable(game: string, on: boolean) { if (on) { cloud.on.add(game); if (game === 'steam:1245620') cloud.conflict.add(game) } else cloud.on.delete(game) }
export function mockSync(game: string, choice: string | null): string {
  if (cloud.conflict.has(game) && !choice) return 'conflict'
  cloud.conflict.delete(game)
  const was = cloud.synced.has(game)
  cloud.synced.add(game)
  return choice === 'cloud' ? 'downloaded' : was ? 'same' : 'uploaded'
}
export function mockFacts(games: string[]): [string, SaveFacts][] {
  return games.filter(g => FOLDERS[g]).map(g => [g, { files: FOLDERS[g][1], bytes: FOLDERS[g][2], newest_ms: Date.now() - H, oldest_ms: Date.now() - 20 * 24 * H, backups: seed(g).length }])
}
