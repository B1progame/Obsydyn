<script lang="ts">
  // Things that sit on top of everything while a game runs: counters, warnings and notices.
  import Icon from './Icon.svelte'
  import { app, pbool, pv, gs, toast, setP, byId, profile, pid, closeOv, openOv, playGame, capture } from './state.svelte'
  import { api } from './api'
  import { onMount } from 'svelte'
  import { bedtimeTick, notice, fam, refreshFam } from './playing.svelte'

  const running = $derived(app.running[0])
  let gpName = $state('')

  // frame rate of the interface itself, counted only while the fps counter is switched on
  $effect(() => {
    if (!pbool('fps')) return
    let n = 0, t0 = performance.now(), raf = 0
    const loop = (t: number) => { n++; if (t - t0 >= 1000) { app.fps = Math.round((n * 1000) / (t - t0)); n = 0; t0 = t }; raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  })

  onMount(() => {
    const on = (e: GamepadEvent) => { gpName = e.gamepad.id.replace(/\(.*\)/, '').slice(0, 40); app.padOff = false; toast('Controller connected') }
    const off = () => { if (running) { app.padOff = true; openOv('padoff') } else toast('Controller disconnected') }
    window.addEventListener('gamepadconnected', on); window.addEventListener('gamepaddisconnected', off)

    // play time today comes from the app, which counts it on disk (a restart does not reset it)
    refreshFam()
    let warned = ''
    const tick = setInterval(async () => {
      if (!app.running.length) return
      await refreshFam()
      bedtimeTick()
      if (!fam.limit) return
      const left = fam.limit + fam.bonus - fam.used
      const wk = pid() + ':' + fam.limit + ':' + fam.bonus
      if (left <= 300 && left > 0 && warned !== wk) { warned = wk; app.warn = { minutes: Math.max(1, Math.ceil(left / 60)) }; notice('5 minutes left today', 'Save your game now') }
      if (left <= 0 && fam.mode !== 'warn' && app.running[0]) {
        toast('Time is up. Closing the game.', 6000, 'family')
        api.quitGame(app.running[0].game)
      }
    }, 5000)
    return () => { window.removeEventListener('gamepadconnected', on); window.removeEventListener('gamepaddisconnected', off); clearInterval(tick) }
  })

</script>

{#if pbool('fps') || pbool('stats')}
  <div class="hud glass">
    {#if pbool('fps')}<span class="n">{app.fps}<small>fps</small></span>{/if}
    {#if pbool('stats')}<span class="s">UI frame rate. GPU, CPU and memory come from the Obsydyn app{running ? ' while ' + (byId(running.game)?.title ?? 'a game') + ' runs' : ''}.</span>{/if}
  </div>
{/if}

{#if app.warn}
  <div class="warn glass" role="alert">
    <span class="ic"><Icon name="clock" size={30} /></span>
    <span class="tx"><b>{app.warn.minutes} minutes left today</b><small>The game closes cleanly when time is up.</small></span>
    <button class="btn sm" data-f onclick={() => openOv('extra')}>Add time</button>
    <button class="btn sm" data-f onclick={() => (app.warn = null)}>OK</button>
  </div>
{/if}

<style>
  .hud { position: absolute; top: 132px; left: 96px; z-index: 70; display: flex; align-items: center; gap: 16px; padding: 10px 22px; border-radius: 22px; pointer-events: none; }
  .n { font-size: 1.75rem; font-weight: 760; font-variant-numeric: tabular-nums; } .n small { font-size: 0.9rem; font-weight: 600; margin-left: 6px; color: var(--dim); }
  .s { font-size: 0.9375rem; color: var(--dim); max-width: 420px; }
  .warn { position: absolute; left: 50%; bottom: 70px; transform: translateX(-50%); z-index: 85; display: flex; align-items: center; gap: 20px; padding: 18px 26px; border-radius: 36px; }
  .ic { width: 56px; height: 56px; border-radius: 18px; display: grid; place-items: center; background: rgba(255, 180, 80, 0.28); }
  .tx { display: flex; flex-direction: column; gap: 3px; font-size: 1.1875rem; } .tx small { font-size: 0.9375rem; color: var(--dim); }
</style>
