// Screens in the house: what a remembered room holds, how it is found again, and what would change.
export interface Room { key: string; name: string; text: string; safe: number; out: string; hdr: '' | 'on' | 'off'; night: boolean }
export type Now = Pick<Room, 'text' | 'safe' | 'out' | 'hdr' | 'night'>

export const ROOM_NAMES = ['Living room', 'Bedroom', 'Kids room', 'Office'] as const
export const SAFE_STEPS = [0, 2, 4, 6, 8]

export function readRooms(raw: string): Room[] {
  try { const l = JSON.parse(raw); return Array.isArray(l) ? l.filter(r => r && typeof r.key === 'string' && typeof r.name === 'string') : [] } catch { return [] }
}
export const findRoom = (rooms: Room[], key: string) => rooms.find(r => r.key === key)
export const saveRoom = (rooms: Room[], room: Room) => [...rooms.filter(r => r.key !== room.key), room]
export const forgetRoom = (rooms: Room[], key: string) => rooms.filter(r => r.key !== key)

/** Only what differs is changed. An empty sound output or HDR choice means "leave it". */
export function roomChanges(room: Room, now: Now): Partial<Now> {
  const c: Partial<Now> = {}
  if (room.text !== now.text) c.text = room.text
  if (room.safe !== now.safe) c.safe = room.safe
  if (room.out && room.out !== now.out) c.out = room.out
  if (room.hdr && room.hdr !== now.hdr) c.hdr = room.hdr
  if (room.night !== now.night) c.night = room.night
  return c
}

/** What to do when a screen is seen: switch a known one, offer a new one once, else nothing.
 *  The very first screen ever seen is only noted: that is the PC's own monitor. */
export function onScreen(rooms: Room[], seen: string[], key: string): 'apply' | 'offer' | 'note' | 'none' {
  if (findRoom(rooms, key)) return 'apply'
  if (seen.includes(key)) return 'none'
  return seen.length ? 'offer' : 'note'
}

/** The picture's size inside the screen, with the safe area (percent per side) left free. */
export const safeScale = (safe: number) => 1 - 2 * Math.min(8, Math.max(0, safe || 0)) / 100
