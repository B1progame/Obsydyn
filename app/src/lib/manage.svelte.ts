// Parents lock and unlock a child profile's online account (managex.rs). The secret stays in the app's backend.
import { native } from './api'
import { manageMock } from './managemock'

export type Child = { profile: number; name: string; linked: boolean; asked: boolean }
export type Report = { id: string; reason: string; note: string; at: number; username: string; displayName: string; messages: { at: number; mine: boolean; text: string }[] }
export type Server = {
  username: string; displayName: string; locked: boolean; opensAt: number; by: string; switchedOn: boolean
  calls: boolean; friends: boolean; groups: boolean; reports: Report[]
}
export type Managed = { state: 'unlinked' | 'ask' | 'waiting' | 'managed'; server: Server | null; bedtime: boolean; has_bedtime: boolean; other?: string | null }
export type Mine = { managed: boolean; locked: boolean; opensAt: number; by: string; calls: boolean; friends: boolean; groups: boolean; infoSeen: number }
export type Change = { locked?: boolean; for?: 'open' | 'today' | 'time'; time?: string; calls?: boolean; friends?: boolean; groups?: boolean; bedtime?: boolean }

/** raise this when the info text changes (the website has the same number) */
export const INFO_VERSION = 1

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!native) return manageMock(cmd, args) as T
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export const children = () => call<Child[]>('manage_children')
export const open = (child: number, pin: string) => call<Managed>('manage_open', { child, pin, tz: tz() })
export const ask = (child: number, pin: string) => call<void>('manage_ask', { child, pin })
export const change = (child: number, pin: string, c: Change) => call<Server>('manage_change', { child, pin, change: { ...c, tz: tz() } })
export const end = (child: number, pin: string) => call<void>('manage_end', { child, pin })
export const mine = () => call<Mine>('manage_mine')
export const infoSeen = () => call<void>('manage_info_seen', { version: INFO_VERSION })
