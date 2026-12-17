// Plays a bundled clip on webviews that differ in what they can decode. Windows (WebView2) plays the H.264
// file; WebKitGTK (Bazzite, the Flatpak, the AppImage) depends on GStreamer plugins that the runtime may
// not ship (H.264 comes from an optional extension), so it gets the royalty-free VP9 file first. A source
// that errors or stalls is retried once as a blob (some WebKitGTK builds do not stream media from the app's
// own protocol) before the next source is tried. The caller shows an animated picture if all of them fail.

export const onLinux = typeof navigator !== 'undefined' && /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)

export type Cand = { url: string; type: string }

/** Resolves true once the clip has really started moving (a frame was drawn and time advanced), false on error or stall. */
export function tryPlay(el: HTMLVideoElement, src: string, budget: number): Promise<boolean> {
  return new Promise(res => {
    let done = false
    const end = (ok: boolean) => {
      if (done) return
      done = true
      clearTimeout(t)
      el.removeEventListener('error', onErr)
      el.removeEventListener('timeupdate', onTime)
      if (!ok) { try { el.pause() } catch { /* nothing to stop */ } el.removeAttribute('src'); el.load() }
      res(ok)
    }
    const onErr = () => end(false)
    const onTime = () => { if (el.currentTime > 0.08 && el.videoWidth > 0) end(true) }
    const t = setTimeout(() => end(false), budget)
    el.addEventListener('error', onErr)
    el.addEventListener('timeupdate', onTime)
    el.src = src
    el.play().catch(() => { /* autoplay refusal shows up as a stall, handled by the budget */ })
  })
}

/** Goes through the candidates the webview says it can play; `plan` receives a label for each step (for tests). */
export async function playFirst(el: HTMLVideoElement, cands: Cand[], alive: () => boolean, deadline: number, plan?: (s: string) => void): Promise<boolean> {
  const t0 = performance.now()
  const left = () => deadline - (performance.now() - t0)
  for (const c of cands) {
    if (!alive()) return false
    if (!el.canPlayType(c.type)) { plan?.('skip ' + c.url); continue }
    if (left() < 600) return false
    plan?.('direct ' + c.url)
    if (await tryPlay(el, c.url, Math.min(onLinux ? 1500 : 3500, left()))) return true
    if (!alive() || left() < 900) return false
    let blob = ''
    try {
      const r = await fetch(c.url)
      if (r.ok) blob = URL.createObjectURL(await r.blob())
    } catch { /* no blob attempt */ }
    if (blob) {
      plan?.('blob ' + c.url)
      if (await tryPlay(el, blob, Math.min(1800, left()))) return true
      URL.revokeObjectURL(blob)
    }
  }
  return false
}
