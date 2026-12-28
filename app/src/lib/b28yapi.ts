// Calls for clips, make space, the PC check, the picture picker and screen changes. In the browser they
// answer with made-up data, so the pages can be looked at without the app.
import { native } from './api'
import type { PcSpecs, Requirements } from './compat'

export type Clip = { id: string; name: string; ts: number; bytes: number }
export type ClipSent = { qr: string; url: string; name: string; secs: number }
export type Listing = { folders: string[]; pictures: string[] }

async function call<T>(cmd: string, args: Record<string, unknown>, mock: () => T): Promise<T> {
  if (!native) return mock()
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

const DAY = 86400_000
let mockClips: Clip[] = [
  { id: 'a1', name: 'Rocket League 2026.12.20 - 21.14.mp4', ts: Date.now() - 4 * DAY, bytes: 86e6 },
  { id: 'a2', name: 'Hades II 2026.12.18 - 19.02.mp4', ts: Date.now() - 6 * DAY, bytes: 142e6 },
]
let mockState: 'waiting' | 'offered' | 'done' = 'done'

const mockPicture = (name: string, small: boolean) => {
  const h = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360
  const [w, ht] = small ? [320, 180] : [1280, 720]
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}" viewBox="0 0 16 9"><rect width="16" height="9" fill="hsl(${h},40%,22%)"/><circle cx="12" cy="3" r="1.4" fill="hsl(${h},60%,70%)"/><path d="M0 9L5 4l4 4 3-2 4 3z" fill="hsl(${h},35%,12%)"/></svg>`)
}

const MOCK_SPECS: PcSpecs = { os: 'windows', windows: 11, x64: true, cpu: 'AMD Ryzen 5 5600X 6-Core Processor', cores: 6, threads: 12, ghz: 3.7, ram_mb: 16300, gpus: [{ name: 'NVIDIA GeForce RTX 3060', vram_mb: 12100 }], free_mb: 212_000 }
const MOCK_REQS: Requirements = {
  minimum: '<strong>Minimum:</strong><br><ul class="bb_ul"><li>Requires a 64-bit processor and operating system<br></li><li><strong>OS:</strong> Windows 10 64-bit<br></li><li><strong>Processor:</strong> Intel Core i5-8400 / AMD Ryzen 5 2600<br></li><li><strong>Memory:</strong> 12 GB RAM<br></li><li><strong>Graphics:</strong> NVIDIA GeForce GTX 1060 6GB / AMD Radeon RX 580<br></li><li><strong>Storage:</strong> 70 GB available space</li></ul>',
  recommended: '<strong>Recommended:</strong><br><ul class="bb_ul"><li><strong>Processor:</strong> Intel Core i7-12700 / AMD Ryzen 7 7800X3D<br></li><li><strong>Memory:</strong> 16 GB RAM<br></li><li><strong>Graphics:</strong> NVIDIA GeForce RTX 3070<br></li><li><strong>Storage:</strong> 70 GB available space</li></ul>',
}

export const extra = {
  clipLibrary: () => call<Clip[]>('clip_library', {}, () => mockClips),
  clipTrimMissing: () => call<string | null>('clip_trim_missing', {}, () => null),
  clipTrim: (id: string, startMs: number, endMs: number) => call<Clip>('clip_trim', { id, startMs, endMs }, () => {
    const from = mockClips.find(c => c.id === id)!
    const made = { id: id + 'c', name: from.name.replace('.mp4', ' cut.mp4'), ts: Date.now(), bytes: from.bytes / 2 }
    mockClips = [made, ...mockClips.filter(c => c.id !== made.id)]
    return made
  }),
  clipSend: (id: string, profile: number) => call<ClipSent>('clip_send', { id, profile }, () => {
    mockState = 'waiting'
    return { qr: '<svg viewBox="0 0 8 8" xmlns="http://www.w3.org/2000/svg"><path fill="#0a0c14" d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 6h2v2H6zM4 1h1v2H4z"/></svg>', url: 'http://192.168.0.2:47800', name: mockClips.find(c => c.id === id)!.name, secs: 600 }
  }),
  clipSendState: () => call<'waiting' | 'offered' | 'done'>('clip_send_state', {}, () => mockState),
  clipSendStop: () => call<void>('clip_send_stop', {}, () => { mockState = 'done' }),
  /** The video of one clip for the preview; empty in the browser. */
  clipSrc: async (id: string) => native ? (await import('@tauri-apps/api/core')).convertFileSrc(id, 'clip') : '',
  cleanupUninstall: (id: string) => call<string>('cleanup_uninstall', { id }, () => 'steam'),
  pcSpecs: () => call<PcSpecs>('pc_specs', {}, () => MOCK_SPECS),
  storeRequirements: (appid: string, german: boolean) => call<Requirements>('store_requirements', { appid, german }, () => MOCK_REQS),
  picturesList: (rel: string) => call<Listing>('pictures_list', { rel }, () => rel ? { folders: [], pictures: ['Beach.jpg', 'Harbour.jpg', 'Lake.png'] } : { folders: ['Holiday', 'Wallpapers'], pictures: ['Mountains.jpg', 'Night city.png', 'Forest.jpg', 'Dunes.jpg'] }),
  picturesImage: (rel: string, small: boolean) => call<string>('pictures_image', { rel, small }, () => mockPicture(rel, small)),
  /** Runs `fn` the moment the screens change; returns how to stop. */
  onScreens: async (fn: () => void) => native ? (await import('@tauri-apps/api/event')).listen('screens-changed', fn) : () => {},
}
