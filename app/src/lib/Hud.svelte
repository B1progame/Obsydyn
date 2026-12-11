<script lang="ts">
  // Things that sit on top of everything while a game runs: counters, warnings and notices.
  import Icon from './Icon.svelte'
  import Pin from './Pin.svelte'
  import { app, pbool, pv, gs, toast, setP, byId, profile, closeOv, openOv, playGame, capture } from './state.svelte'
  import { api } from './api'
  import { onMount } from 'svelte'
  import { bedtimeTick, notice } from './playing.svelte'

  const running = $derived(app.running[0])
  let gpName = $state('')
  let askPin = $state(false)
  let pinCmp: ReturnType<typeof Pin> | undefined = $state()

  onMount(() => {
    // frame rate of the interface itself. A running game reports its own through the backend later.
    let n = 0, t0 = performance.now(), raf = 0
    const loop = (t: number) => { n++; if (t - t0 >= 1000) { app.fps = Math.round((n * 1000) / (t - t0)); n = 0; t0 = t }; raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)

    const on = (e: GamepadEvent) => { gpName = e.gamepad.id.replace(/\(.*\)/, '').slice(0, 40); app.padOff = false; toast('Controller connected') }
    const off = () => { if (running) { app.padOff = true; openOv('padoff') } else toast('Controller disconnected') }
    window.addEventListener('gamepadconnected', on); window.addEventListener('gamepaddisconnected', off)

    // play time today, for the daily limit
    const tick = setInterval(() => {
      if (!app.running.length) return
      app.today += 5
      bedtimeTick()
      const lim = parseInt(pv('limit', 'off'))
      if (!lim) return
      const left = lim * 60 - app.today
      if (left <= 300 && left > 295) { app.warn = { minutes: 5 }; notice('5 minutes left today', 'Save your game now') }
      if (left <= 0 && pv('limit_mode', 'quit') !== 'warn' && app.running[0]) {
        toast('Time is up. Closing the game.', 6000)
        api.quitGame(app.running[0].game)
      }
    }, 5000)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('gamepadconnected', on); window.removeEventListener('gamepaddisconnected', off); clearInterval(tick) }
  })

  async function addTime(p: string) {
    const owner = app.profiles.find(x => x.kind.kind === 'full' && x.pin)
    if (owner && p !== owner.pin) { pinCmp?.wrong(); return }
    app.today -= 30 * 60; app.warn = null; askPin = false; toast('30 minutes added')
  }
</script>

{#if pbool('fps') || pbool('stats')}
  <div class="hud glass">
    {#if pbool('fps')}<span class="n">{app.fps}<small>fps</small></span>{/if}
    {#if pbool('stats')}<span class="s">UI frame rate. GPU, CPU and memory come from the Obsydyn app{running ? ' while ' + (byId(running.game)?.title ?? 'a game') + ' runs' : ''}.</span>{/if}
  </div>
{/if}

{#if app.warn}
  <div class="warn glass">
    {#if !askPin}
      <span class="ic"><Icon name="clock" size={30} /></span>
      <span class="tx"><b>{app.warn.minutes} minutes left today</b><small>The game closes cleanly when time is up.</small></span>
      <button class="btn sm" data-f onclick={() => (askPin = true)}>Add time</button>
      <button class="btn sm" data-f onclick={() => (app.warn = null)}>OK</button>
    {:else}
      <Pin bind:this={pinCmp} title="Parent PIN" onsubmit={addTime} oncancel={() => (askPin = false)} />
    {/if}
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
