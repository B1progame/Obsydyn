// What is really connected right now: the controllers the browser engine sees, and the network.
export const pads = $state({ list: [] as { index: number; name: string }[] })
export const net = $state({ online: typeof navigator === 'undefined' || navigator.onLine })

const clean = (id: string) => id.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Controller'

/** Keeps `pads` and `net` current while something on screen shows them. Returns how to stop. */
export function watchDevices() {
  let before = ''
  const look = () => {
    net.online = navigator.onLine
    const l = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected).map(p => ({ index: p.index, name: clean(p.id) }))
    const now = JSON.stringify(l)
    if (now !== before) { before = now; pads.list = l }
  }
  look()
  const t = setInterval(look, 2000)
  return () => clearInterval(t)
}
