(() => {
  // The one controller the pages of Obsydyn's browser listen to. The engine often hears nothing from a PlayStation pad over
  // Bluetooth, so Obsydyn's own reader (web.rs, `feed`) hands its state in here while this window is in front.
  if (window.top !== window || window.__obsPad) return
  let nat = null, at = 0
  const real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : () => []
  const sony = p => /054c|dualsense|dualshock|wireless controller|playstation/i.test(p.id) && !/xbox/i.test(p.id)
  const fresh = () => nat && nat.connected && performance.now() - at < 3500
  const own = index => {
    const buttons = []
    for (let i = 0; i < 18; i++) { const on = (nat.buttons & (1 << i)) !== 0, v = i === 6 ? nat.lt : i === 7 ? nat.rt : on ? 1 : 0; buttons.push({ pressed: on, touched: on, value: v }) }
    return { id: nat.name + ' (STANDARD GAMEPAD Vendor: 054c Product: ' + nat.product.toString(16).padStart(4, '0') + ')', index, connected: true, mapping: 'standard', timestamp: at, buttons, axes: [...nat.axes], vibrationActuator: null, hapticActuators: [] }
  }
  // the same slots as the engine's, with the PlayStation pad's own state in its place
  const pads = () => {
    const l = [...real()]
    if (!fresh()) return l
    let i = l.findIndex(p => p && p.connected && sony(p))
    if (i < 0) i = l.findIndex(p => !p)
    if (i < 0) i = l.length
    l[i] = own(i)
    return l
  }
  window.__obsPad = () => { const l = pads().filter(p => p && p.connected); return l.find(p => p.buttons.some(b => b.pressed)) || l.find(p => p.axes.some(v => Math.abs(v) > 0.3)) || l[0] }
  window.__obsPadFeed = s => {
    const was = fresh()
    nat = s; at = performance.now()
    // a web game asks the browser itself: it gets the pad there, and is told that one is connected
    if (window.__obsMode !== 'game' || was || !s.connected) return
    try {
      navigator.getGamepads = pads
      const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: pads().find(p => p && sony(p)) })
      window.dispatchEvent(e)
    } catch (x) {}
  }
})()
