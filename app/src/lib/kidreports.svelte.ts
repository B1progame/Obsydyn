// A child's play time for the parents' page of the website (reportx.rs). Keys and token stay in the app's backend.
import { native } from './api'

export type Kid = { profile: number; name: string; on: boolean; at: number }
export type Offer = { code: string; check: string; secs: number }

let polls = 0
let linked = false
function mock(cmd: string): unknown {
  switch (cmd) {
    case 'reports_children': return [{ profile: 2, name: 'Mika', on: linked, at: linked ? Math.floor(Date.now() / 1000) - 120 : 0 }]
    case 'reports_mine': return /[?&]reports=1/.test(location.search)
    case 'reports_link': polls = 0; return { code: 'KM4T-9WXB', check: '481 920 337 065', secs: 600 }
    case 'reports_poll': if (++polls < 4) return 'waiting'; linked = true; return 'linked'
    case 'reports_end': linked = false; return null
    default: return null
  }
}
async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!native) return mock(cmd) as T
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}
export const kids = () => call<Kid[]>('reports_children')
export const mine = () => call<boolean>('reports_mine')
export const link = (child: number, pin: string) => call<Offer>('reports_link', { child, pin })
export const poll = (child: number, pin: string) => call<'waiting' | 'linked' | 'expired'>('reports_poll', { child, pin })
export const end = (child: number, pin: string) => call<void>('reports_end', { child, pin })
