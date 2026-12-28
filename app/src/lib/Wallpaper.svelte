<script lang="ts">
  // The animated wallpaper. A live landscape (land/, three.js) where the graphics card can take it; until that is ready, and
  // with reduced effects, the scene from scenes.ts drawn on a small canvas. While a game runs the landscape is kept as one
  // picture and the graphics card is given back completely; with reduced motion as well.
  import { makeScene, SCENE_SIZE, type Pal } from './scenes'
  import { slowly } from './slow'
  import { fxLow } from './fxlevel.svelte'
  import { hasLand, land, loadLand, quality, setQuality } from './land/live.svelte'
  import { judge, lines, pace } from './land/pace'
  import type { Quality, Stage } from './land/kit'
  let { scene, pal, still = false }: { scene: string; pal: Pal; still?: boolean } = $props()
  let cv: HTMLCanvasElement, photo: HTMLCanvasElement
  let box: HTMLDivElement
  let shown = $state(false), mode = $state<'none' | 'live' | 'photo'>('none')
  let failed = $state(false), again = $state(0)
  const wants = $derived(hasLand(scene) && !fxLow() && !failed)

  // the drawn scene: moves only where there is no landscape
  $effect(() => {
    if (mode !== 'none') return
    const draw = makeScene(scene, pal), x = cv.getContext('2d')!, t0 = performance.now() - 40000 * Math.random()
    draw(x, (performance.now() - t0) / 1000)
    shown = true
    if (still || wants) return
    return slowly(now => { if (!document.hidden) draw(x, (now - t0) / 1000) }, fxLow() ? 4 : 2)
  })

  $effect(() => {
    if (!wants) { mode = 'none'; land.on = false; return }
    if (still && mode === 'photo') return
    void again
    const rest = still, name = scene
    let gone = false, lost = false, stop = () => {}, s: Stage | undefined, el: HTMLCanvasElement | undefined
    const size = (q: Quality): [number, number] => {
      const r = box.getBoundingClientRect(), h = Math.min(lines(q), Math.round(r.height * (window.devicePixelRatio || 1))) || 720
      return [Math.round(h * (r.width / r.height || 16 / 9)), h]
    }
    const run = async () => {
      // right after the start, or while someone flicks through the wallpapers, the wish changes again at once
      await new Promise(r => setTimeout(r, 300))
      let q = quality()
      while (q >= 0 && !gone) {
        const [w, h] = size(q as Quality)
        el = document.createElement('canvas')
        el.className = 'live'
        // the driver restarted or the PC slept: build it again, at most three times
        el.addEventListener('webglcontextlost', e => {
          e.preventDefault()
          if (gone || !s) return
          lost = true; stop(); el?.remove(); mode = 'none'; land.on = false
          if (again < 3) setTimeout(() => { if (!gone) again++ }, 1500); else failed = true
        })
        const { stage } = await import('./land/kit')
        s = await stage(el, await loadLand(name), q as Quality, () => gone)
        if (!s || gone) { s?.dispose(); s = undefined; return }
        s.size(w, h)
        const ms = s.cost(), next = judge(q as Quality, ms)
        if (next !== q) { setQuality(next); q = next; s.dispose(); s = undefined; continue }
        const from = performance.now() - 20000
        if (rest) { keep(20); return }
        box.append(el)
        s.draw(20)
        requestAnimationFrame(() => { if (el) el.style.opacity = '1' })
        mode = 'live'; land.on = true
        let lap = 0, last = [w, h].join()
        stop = slowly(now => {
          // in the background, or with another window in front, it hardly moves
          if (document.hidden || (!document.hasFocus() && ++lap % 5)) return
          const [a, b] = size(q as Quality)
          if ([a, b].join() !== last) { last = [a, b].join(); s!.size(a, b) }
          s!.draw((now - from) / 1000)
          at = (now - from) / 1000
        }, pace(ms))
        return
      }
      if (!gone) { mode = 'none'; land.on = false; failed = true }
    }
    let at = 20
    // keeps the last picture and lets go of the graphics card
    const keep = (t: number) => {
      if (!s) return
      if (!el || !photo || lost) { s.dispose(); s = undefined; return }
      s.draw(t)
      photo.width = el.width; photo.height = el.height
      photo.getContext('2d')!.drawImage(el, 0, 0)
      mode = 'photo'; land.on = true
      s.dispose(); s = undefined
    }
    void run().catch(e => { console.warn('landscape', e); if (!gone) { mode = 'none'; land.on = false; failed = true } })
    return () => {
      gone = true; stop()
      if (s) keep(at)
      el?.remove()
    }
  })
  $effect(() => () => { land.on = false })
</script>

<div class="box" bind:this={box} aria-hidden="true">
  <canvas class="drawn" bind:this={cv} width={SCENE_SIZE.W} height={SCENE_SIZE.H} class:shown></canvas>
  <canvas class="photo" bind:this={photo} class:shown={mode !== 'none'}></canvas>
</div>

<style>
  .box { position: absolute; inset: 0; }
  .box :global(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; }
  .box .shown { opacity: 1; }
</style>
