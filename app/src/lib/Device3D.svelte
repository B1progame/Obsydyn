<script lang="ts">
  // One canvas with 3D device models that move with the input. Keys and mouse are heard only while this
  // is on screen and the window has the focus; what is down lives in memory only, nothing is kept or sent.
  import type { Snippet } from 'svelte'
  import type { Stage, StageItem, StageOpts } from './stage3d'
  import { app, pv } from './state.svelte'
  import { fxLow } from './fxlevel.svelte'
  import { getPads } from './padsrc.svelte'

  let { items, view = 'test', tilt, touches, fallback, label = '' }: {
    items: StageItem[]; view?: 'test' | 'scene'; label?: string
    tilt?: StageOpts['tilt']; touches?: StageOpts['touches']
    /** shown when there is no 3D: no WebGL, or a model did not load */
    fallback?: Snippet
  } = $props()
  let canvas = $state<HTMLCanvasElement>()
  let failed = $state(false), ready = $state(false)

  const keys = $derived(items.some(i => i.kind === 'keyboard'))
  const mouse = $derived(items.some(i => i.kind === 'mouse'))
  // the stage is rebuilt only when what it shows changes, not on every new reading of the list
  const shape = $derived(view + items.map(i => `${i.kind}:${!!i.armed}:${i.color ?? ''}`).join('|'))

  $effect(() => {
    void shape
    const el = canvas
    if (!el) return
    let stage: Stage | null = null, gone = false
    const list: StageItem[] = items.map(it => ({ kind: it.kind, color: it.color, armed: it.armed, pad: it.pad }))
    const still = fxLow() || pv('reduce_motion', 'false') === 'true' || pv('animations', 'true') === 'false' || matchMedia('(prefers-reduced-motion: reduce)').matches
    const accent = getComputedStyle(el).getPropertyValue('--ac').trim() || '#8b7bff'
    const hasKeys = keys, hasMouse = mouse, scene = view === 'scene'
    ready = false
    import('./stage3d')
      .then(m => gone ? null : m.createStage(el, { items: list, view, accent, still, tilt, touches, paused: () => document.hidden || app.running.length > 0 }))
      .then(s => {
        if (!s) return
        if (gone) { s.dispose(); return }
        stage = s; ready = true
        if (import.meta.env.DEV) (window as any).__stage3d = s
      })
      .catch(e => { console.warn(e); if (!gone) failed = true })

    const lost = (e: Event) => { e.preventDefault(); if (!gone) failed = true }
    el.addEventListener('webglcontextlost', lost)
    // any button or key skips the build-up
    let wasDown = true
    const poll = scene ? setInterval(() => {
      const d = getPads().some(p => p.buttons.some(b => b.pressed))
      if (d && !wasDown) stage?.skip()
      wasDown = d
    }, 90) : 0

    const held = new Set<string>()
    const key = (code: string, on: boolean) => { if (on) held.add(code); else held.delete(code); stage?.key(code, on) }
    const release = () => { for (const c of [...held]) key(c, false) }
    const onKey = (e: KeyboardEvent) => {
      if (!e.code || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      const on = e.type === 'keydown'
      key(e.code, on)
      if (!on) return
      stage?.skip()
      // typing only moves the picture: it must not press shortcuts or leave the page. Going back and
      // moving the focus keep working.
      if (hasKeys && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(Escape|Arrow\w+|Enter|NumpadEnter|Tab|F\d+)$/.test(e.code)) { e.preventDefault(); e.stopPropagation() }
    }
    const onDown = (e: MouseEvent) => key('M' + e.button, true)
    const onUp = (e: MouseEvent) => { key('M' + e.button, false); if (e.button > 2) e.preventDefault() }
    const onWheel = (e: WheelEvent) => stage?.wheel(e.deltaY)
    const onMove = (e: MouseEvent) => stage?.motion(e.movementX, e.movementY)
    if (hasKeys) { window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true) }
    if (hasMouse) {
      window.addEventListener('mousedown', onDown, true); window.addEventListener('mouseup', onUp, true)
      window.addEventListener('wheel', onWheel, { capture: true, passive: true }); window.addEventListener('mousemove', onMove, true)
    }
    window.addEventListener('blur', release)
    return () => {
      gone = true
      clearInterval(poll)
      release()
      window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('mousedown', onDown, true); window.removeEventListener('mouseup', onUp, true)
      window.removeEventListener('wheel', onWheel, true); window.removeEventListener('mousemove', onMove, true)
      window.removeEventListener('blur', release)
      el.removeEventListener('webglcontextlost', lost)
      stage?.dispose()
      stage = null
    }
  })
</script>

{#if failed}
  {@render fallback?.()}
{:else}
  <!-- a new canvas for every stage: a released context cannot be used again -->
  {#key shape}<canvas bind:this={canvas} class:ready aria-label={label}></canvas>{/key}
{/if}

<style>
  canvas { display: block; width: 100%; height: 100%; min-height: 0; opacity: 0; transition: opacity 0.25s ease; }
  canvas.ready { opacity: 1; }
</style>
