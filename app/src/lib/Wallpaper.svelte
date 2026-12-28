<script lang="ts">
  // The animated wallpaper: a scene from scenes.ts drawn on a canvas. It rests (one still frame)
  // while a game runs, while the window is hidden, and with reduced motion.
  import { makeScene, SCENE_SIZE, type Pal } from './scenes'
  import { fxLow } from './fxlevel.svelte'
  import { slowly } from './slow'
  let { scene, pal, still = false }: { scene: string; pal: Pal; still?: boolean } = $props()
  let cv: HTMLCanvasElement
  let shown = $state(false)

  $effect(() => {
    const draw = makeScene(scene, pal)
    const x = cv.getContext('2d')!
    const t0 = performance.now() - 40000 * Math.random()
    let skip = false
    const frame = (now: number) => {
      // slow motion needs few frames: 20 a second, 10 with reduced effects
      if ((fxLow() && (skip = !skip)) || document.hidden) return
      draw(x, (now - t0) / 1000)
    }
    draw(x, (performance.now() - t0) / 1000)
    shown = true
    if (!still) return slowly(frame, 2)
  })
</script>

<canvas aria-hidden="true" bind:this={cv} width={SCENE_SIZE.W} height={SCENE_SIZE.H} class:shown></canvas>

<style>
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; }
  canvas.shown { opacity: 1; }
</style>
