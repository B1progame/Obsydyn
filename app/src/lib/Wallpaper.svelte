<script lang="ts">
  // The animated wallpaper. A live landscape (land/, three.js) where the graphics card can take it; until that is ready, and
  // with reduced effects, the scene from scenes.ts drawn on a small canvas. While a game runs the landscape is kept as one
  // picture and the graphics card is given back completely; with reduced motion as well.
  import { makeScene, SCENE_SIZE, type Pal } from './scenes'
  import { slowly } from './slow'
  import { fxLow, fxStill } from './fxlevel.svelte'
  import { hasLand, land, loadLand, onLinux, prove, quality, setQuality } from './land/live.svelte'
  import { judge, lines, pace } from './land/pace'
  import { inFrame, inPage, type Live } from './land/frame'
  import type { Quality } from './land/kit'
  import { wallApi } from './wallnet.svelte'
  let { scene, pal, still = false, wait = false, net = '', rest: held = false }: { scene: string; pal: Pal; still?: boolean; wait?: boolean; net?: string; rest?: boolean } = $props()
  // `rest`: nobody sees it move (a game's picture or an open menu lies over it). It stands still and goes on from there.
  let resting = false
  $effect(() => { resting = held })
  let cv: HTMLCanvasElement, photo: HTMLCanvasElement
  let box: HTMLDivElement
  let shown = $state(false), mode = $state<'none' | 'live' | 'photo'>('none')
  let failed = $state(false), again = $state(0)
  // which landscape the still picture is of
  let pictured = $state('')
  const wants = $derived((!!net || hasLand(scene)) && !fxLow() && !failed)

  // the drawn scene: moves only where there is no landscape
  $effect(() => {
    if (mode !== 'none') return
    const draw = makeScene(scene, pal), x = cv.getContext('2d')!, t0 = performance.now() - 40000 * Math.random()
    draw(x, (performance.now() - t0) / 1000)
    shown = true
    if (still || wants) return
    return slowly(now => { if (!document.hidden && !resting) draw(x, (now - t0) / 1000) }, fxLow() ? 4 : 2)
  })

  // on battery it moves half as often
  let battery = false
  const cell = (navigator as any).getBattery?.()
  cell?.then?.((b: any) => { const see = () => (battery = !b.charging); see(); b.addEventListener('chargingchange', see) }).catch(() => {})

  // not while the start animation covers everything; later ones (another player) do not stop it
  let begun = $state(false)
  // a newer version from GitHub that does not run: the built-in one of the same name takes its place
  let bad = $state('')
  $effect(() => { if (!wait) begun = true })

  $effect(() => {
    if (!wants) { mode = 'none'; land.on = false; return }
    // `calm`: the screen could not keep up (fxlevel.svelte.ts); unlike `still` a newly chosen landscape still gets its picture
    const calm = fxStill(), name = scene, from = net === bad ? '' : net
    if (!begun || (still && mode === 'photo') || (calm && mode === 'photo' && pictured === from + name)) return
    void again
    const rest = still || calm
    let gone = false, stop = () => {}, s: Live | undefined, at = 20
    const size = (q: Quality): [number, number] => {
      const r = box.getBoundingClientRect(), h = Math.min(lines(q), Math.round(r.height * (window.devicePixelRatio || 1))) || 720
      return [Math.round(h * (r.width / r.height || 16 / 9)), h]
    }
    // the driver restarted or the PC slept: build it again, at most three times
    const lost = () => {
      if (gone || !s) return
      stop(); s.dispose(); s = undefined; mode = 'none'; land.on = false
      if (again < 3) setTimeout(() => { if (!gone) again++ }, 1500); else failed = true
    }
    const run = async () => {
      // while someone flicks through the wallpapers, the wish changes again at once
      await new Promise(r => setTimeout(r, 300))
      if (gone) return
      const code = from ? await wallApi.code(from) : '', b = from ? undefined : await loadLand(name)
      let q = quality()
      while (q >= 0 && !gone) {
        const [w, h] = size(q as Quality), o = { box, q: q as Quality, w, h, gone: () => gone, lost }
        const l = b ? await inPage(b, o) : await inFrame(code, o)
        if (!l || gone) { l?.dispose(); return }
        s = l
        const next = judge(q as Quality, s.ms)
        if (next !== q) { setQuality(next); q = next; s = undefined; l.dispose(); continue }
        prove(q as Quality, s.ms)
        let begin = performance.now() - 20000, stood = 0
        if (rest) { await keep(20); return }
        s.draw(20)
        requestAnimationFrame(() => { l.el.style.opacity = '1' })
        mode = 'live'; land.on = true
        let lap = 0, last = [w, h].join()
        stop = slowly(now => {
          // in the background, or with another window in front, it hardly moves
          if (resting) { stood ||= now; return }
          if (stood) { begin += now - stood; stood = 0 }
          if (document.hidden || ++lap % (document.hasFocus() ? (battery ? 2 : 1) : 5)) return
          const [a, c] = size(q as Quality)
          if ([a, c].join() !== last) { last = [a, c].join(); l.size(a, c) }
          at = (now - begin) / 1000
          l.draw(at)
        }, pace(s.ms, onLinux()))
        return
      }
      if (!gone) fail()
    }
    const fail = () => { mode = 'none'; land.on = false; if (from === 'live/' + scene && hasLand(scene)) bad = from; else failed = true }
    // keeps the last picture and lets go of the graphics card
    const keep = async (t: number) => {
      const l = s
      s = undefined
      if (!l) return
      try {
        const p = await l.still(t)
        if (photo) { photo.width = p.width; photo.height = p.height; photo.getContext('2d')!.drawImage(p, 0, 0); mode = 'photo'; pictured = from + name; land.on = true }
      } catch { /* the drawn scene stays */ }
      l.dispose()
    }
    void run().catch(e => { console.warn('landscape', e); if (!gone) fail() })
    return () => { gone = true; stop(); void keep(at) }
  })
  $effect(() => () => { land.on = false })
</script>

<div class="box" bind:this={box} aria-hidden="true">
  <canvas class="drawn" bind:this={cv} width={SCENE_SIZE.W} height={SCENE_SIZE.H} class:shown></canvas>
  <canvas class="photo" bind:this={photo} class:shown={mode !== 'none'}></canvas>
</div>

<style>
  .box { position: absolute; inset: 0; }
  .box :global(canvas), .box :global(iframe) { border: 0; pointer-events: none; position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; }
  .box .shown { opacity: 1; }
</style>
