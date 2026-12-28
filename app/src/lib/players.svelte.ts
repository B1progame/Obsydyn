// More than one person on one console: the controller that was in use first belongs to the active
// profile (player 1). When another controller presses A or Start on the Home screen, a card asks who
// is playing with it, a profile or a guest. Those seats are for split screen and family play; the
// switch "Join with a controller" in Settings turns the whole thing off.
import { app, gbool, openOv, closeOv, pv } from './state.svelte'
import { couchKey, parseCouch, toPlayers } from './padcouch'

export type Seat = { pad: number; id: number | null; name: string; guest: boolean }
export const players = $state({
  /** index of the controller of player 1, or -1 before any was used */
  owner: -1,
  /** the controller that is being asked who it is */
  joining: -1,
  seats: [] as Seat[],
})

export const seatOf = (pad: number) => players.seats.find(s => s.pad === pad)
/** 1 for the first controller, 2 and up for those that joined in the order they did. */
export function playerNumber(pad: number): number {
  if (pad === players.owner) return 1
  const i = players.seats.findIndex(s => s.pad === pad)
  return i < 0 ? 0 : i + 2
}

export function join(pad: number, s: Omit<Seat, 'pad'>) {
  players.seats = [...players.seats.filter(x => x.pad !== pad), { pad, ...s }]
  players.joining = -1
  closeOv('padjoin')
}
export function leave(pad: number) { players.seats = players.seats.filter(s => s.pad !== pad) }
export function cancelJoin() { players.joining = -1; closeOv('padjoin') }

const was: Record<number, boolean> = {}
let couchFor = ''
/** A game that has its own note of who holds which controller gets it back as it starts. */
function applyCouch(pads: Gamepad[]) {
  const id = app.launching?.id ?? ''
  if (id === couchFor) return
  couchFor = id
  const saved = id ? parseCouch(pv(couchKey(id))) : []
  if (!saved.length) return
  const r = toPlayers(saved, pads)
  if (r.owner >= 0) players.owner = r.owner
  players.seats = r.seats
}
/**
 * Called every frame with the connected controllers. A controller that is not player 1 and has no seat
 * asks to join when it presses A or Start on the Home screen with nothing else open and no game running.
 */
export function watchJoin(pads: Gamepad[]): boolean {
  let opened = false
  applyCouch(pads)
  if (players.owner >= 0 && !pads.some(p => p.index === players.owner)) { leave(players.owner); players.owner = -1 }
  for (const s of players.seats) if (!pads.some(p => p.index === s.pad)) leave(s.pad)
  const home = app.ready && !app.intro && app.tab === 'home' && !app.detailFor && app.ov.length === 0 && !app.running.length && !app.launching
  for (const p of pads) {
    const down = !!(p.buttons[0]?.pressed || p.buttons[9]?.pressed)
    const edge = down && !was[p.index]
    was[p.index] = down
    if (players.owner < 0 && p.buttons.some(b => b.pressed)) players.owner = p.index
    if (!edge || !home || !gbool('pad_join', true)) continue
    if (p.index === players.owner || seatOf(p.index) || pads.length < 2 || p.buttons.length < 10) continue
    players.joining = p.index
    openOv('padjoin')
    opened = true
  }
  return opened
}
