// The plain logic of "devices that may wake this PC": which 3D model and pad belong to an entry, which
// entry sent a press, and when turning one off leaves only the power button (tools/wakers.test.mjs).
export type WakeState = 'armed' | 'off' | 'cannot' | 'bios' | 'unknown'
export type WakeDev = {
  id: string; group: 'controller' | 'keyboard' | 'mouse'; name: string; kind: string; conn: string; present: boolean
  state: WakeState; vp: string; hids: string[]; programmable: string[]; armed: string[]; changed: boolean
}

/** Which 3D model stands for a device. */
export const modelOf = (d: WakeDev) => d.group === 'keyboard' ? 'keyboard' as const : d.group === 'mouse' ? 'mouse' as const
  : d.kind === 'ps' ? 'ps' as const : d.kind === 'switch' ? 'switch' as const : 'xbox' as const

/** The pad that moves this controller's model; two of the same model take one each, in order. */
export function padFor<P extends { id: string }>(d: WakeDev, shown: WakeDev[], pads: P[]): P | null {
  const twins = shown.filter(o => o.group === 'controller' && modelOf(o) === modelOf(d))
  return pads.filter(p => matchPad(p.id, [d]).length > 0)[Math.max(0, twins.indexOf(d))] ?? null
}

/** The vendor code only tells two devices of the same name apart; alone it says nothing to anyone. */
export const needsCode = (d: WakeDev, list: WakeDev[]) => d.group !== 'controller' && !!d.vp && list.filter(o => o.name === d.name).length > 1

/** The list entries a press of this web gamepad can mean (several when two are the same model). */
export function matchPad(padId: string, list: WakeDev[]): WakeDev[] {
  const pads = list.filter(d => d.group === 'controller')
  const m = /vendor:\s*([0-9a-f]{4})\s*product:\s*([0-9a-f]{4})/i.exec(padId)
  const exact = m ? pads.filter(d => d.vp === `${m[1]}:${m[2]}`.toLowerCase()) : []
  const found = exact.length ? exact : pads.filter(d => d.kind === (/xinput|xbox/i.test(padId) ? 'xbox' : /054c|dualsense|dualshock|wireless controller/i.test(padId) ? 'ps' : 'pad'))
  return found.some(d => d.present) ? found.filter(d => d.present) : found
}

/** The entry a key or mouse button came from, by its input device. */
export const matchHid = (instance: string, list: WakeDev[]) => list.find(d => d.hids.includes(instance.toUpperCase()))

/** True when switching this one off leaves no listed device that can wake: only the power button then. */
export const lastOne = (d: WakeDev, list: WakeDev[]) =>
  !list.some(o => o.armed.some(n => !d.armed.includes(n)))
