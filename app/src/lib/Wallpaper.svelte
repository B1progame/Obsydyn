<script lang="ts">
  // The animated wallpaper: a scene from scenes.ts drawn on a canvas. It rests (one still frame)
  // while a game runs, while the window is hidden, and with reduced motion.
  import { makeScene, SCENE_SIZE, type Pal } from './scenes'
  let { scene, pal, still = false }: { scene: string; pal: Pal; still?: boolean } = $props()
  let cv: HTMLCanvasElement
  let shown = $state(false)

  $effect(() => {
    const draw = makeScene(scene, pal)
    const x = cv.getContext('2d')!
    const t0 = performance.now() - 40000 * Math.random()
    let raf = 0, last = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (now - last < 33) return // about 30 frames a second is plenty for slow motion
      last = now
      if (document.hidden) return
      draw(x, (now - t0) / 1000)
    }
    draw(x, (performance.now() - t0) / 1000)
    shown = true
    if (!still) raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  })
</script>

<canvas bind:this={cv} width={SCENE_SIZE.W} height={SCENE_SIZE.H} class:shown></canvas>

<style>
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.9s ease; }
  canvas.shown { opacity: 1; }
</style>
