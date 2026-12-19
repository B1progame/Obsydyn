<script lang="ts">
  // The theme of the highlighted game, as an option (off by default): a music file from the soundtrack folder
  // when there is one for the game, else the sound of its Steam trailer. Low volume, a slow fade in and out, and
  // never pitched: sounds play as they are. The calm background music waits while this plays.
  import { untrack } from 'svelte'
  import Trailer from './Trailer.svelte'
  import { trailerFor } from './Backdrop.svelte'
  import { api } from './api'
  import { app, byId, gs, pv } from './state.svelte'
  import { gm } from './libmeta.svelte'

  const on = $derived(pv('game_music', 'off') === 'on' && !app.running.length && !app.offline && app.ov.length === 0)
  // low: the music volume of the settings, quieter still, never above a quarter
  const level = $derived(Math.min(0.25, parseFloat(pv('vol_music', '0.35')) * parseFloat(pv('vol_main', '0.8')) * 0.7))
  let want = $state('')       // the game whose theme should play
  let id = $state('')         // the game whose theme plays now
  let vid = $state<string | null>(null)
  let file = $state<string | null>(null)
  let vol = $state(0)
  let audio = $state<HTMLAudioElement | null>(null)
  let fader: ReturnType<typeof setInterval> | undefined

  function ramp(to: number, ms: number, done?: () => void) {
    clearInterval(fader)
    const from = vol, t0 = performance.now()
    fader = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms)
      vol = from + (to - from) * (k * k * (3 - 2 * k))
      if (k >= 1) { clearInterval(fader); done?.() }
    }, 50)
  }
  $effect(() => { gm.active = vol > 0.005; return () => { gm.active = false } })
  $effect(() => { if (audio) audio.volume = Math.max(0, Math.min(1, vol)) })

  // the choice settles for a moment before anything plays
  $effect(() => {
    const g = on ? byId(app.sel) : undefined
    const next = g?.installed !== undefined && g ? g.id : ''
    const t = setTimeout(() => (want = next), next ? 1800 : 0)
    return () => clearTimeout(t)
  })
  $effect(() => {
    const target = want
    if (target === id) { if (target) untrack(() => { if (Math.abs(vol - level) > 0.01) ramp(level, 1500) }); return }
    // fade the old theme out, then start the new one
    ramp(0, 900, () => {
      vid = null; file = null; id = target
      if (!target) return
      const g = byId(target)
      if (!g) return
      const dir = gs('soundtrack_dir', '').trim()
      ;(async () => {
        if (dir) {
          const l = await api.soundtrackList(dir, g.title).catch(() => [] as string[])
          if (l.length && target === id) {
            const b64 = await api.soundtrackRead(dir, l[Math.floor(Math.random() * l.length)]).catch(() => '')
            if (b64 && target === id) { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); file = URL.createObjectURL(new Blob([bin])); return }
          }
        }
        const u = await trailerFor(g)
        if (target === id) vid = u
      })()
    })
  })
  $effect(() => { const f = file; return () => { if (f) URL.revokeObjectURL(f) } })
  // once something plays, the volume comes up slowly
  const started = () => ramp(level, 2500)
</script>

{#if id && on}
  <div class="gm" aria-hidden="true">
    {#if file}<audio bind:this={audio} src={file} autoplay onplay={started} onended={() => (file = null)}></audio>
    {:else if vid}<Trailer control={false} src={vid} sound volume={vol} loop delay={0} onplay={started} />{/if}
  </div>
{/if}

<style>
  .gm { position: absolute; width: 2px; height: 2px; overflow: hidden; opacity: 0; pointer-events: none; }
</style>
