<script lang="ts">
  // More for the Control Center's Performance pane: the running game's real numbers, the overlay,
  // HDR, and what variable refresh rate needs.
  import Row from './Row.svelte'
  import { app, gbool, setG, toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import { api, type PerfInfo } from './api'
  import { onDestroy } from 'svelte'

  let info = $state<PerfInfo | null>(null)
  let ov = $state(false)
  const load = () => api.perfInfo().then(v => (info = v)).catch(() => {})
  load()
  const t = setInterval(load, 1500)
  onDestroy(() => clearInterval(t))
  const linux = $derived(app.platform === 'linux')
  const run = $derived(app.running[0])
  const live = $derived(info?.live)
  async function overlay(on: boolean) { try { await api.perfOverlay(on); ov = on } catch (e) { toast(String(e)) } }
  async function hdr(on: boolean) { try { await api.perfSetHdr(on); await load() } catch (e) { toast(String(e)) } }
</script>

{#if run}
  <div class="fps lg-inset">
    <small>{tr('Frame rate')}</small>
    {#if live?.fps != null}<b>{Math.round(live.fps)}</b><span>{live.ms ? live.ms.toFixed(1) + ' ms · ' : ''}{live.source}</span>
    {:else}<b>–</b><span>{live?.note || (linux ? tr('MangoHud shows it in the game, when it is on for this game') : tr('Needs PresentMon: Obsydyn reads it when it is installed'))}</span>{/if}
  </div>
{/if}
{#if !linux}<Row label="Numbers over the game" desc="A small window with the frame rate (when PresentMon is there), CPU, GPU and memory. It takes no clicks." kind="toggle" on={ov} onchange={v => overlay(!!v)} />{/if}
<Row label="Frame overlay in every game" desc={linux ? 'MangoHud in games Obsydyn starts. Each game can choose on its page.' : 'The numbers window opens with games Obsydyn starts. Each game can choose on its page.'} kind="toggle" on={gbool('perf_hud', false)} onchange={v => setG('perf_hud', String(!!v))} />
{#if info?.hdr?.supported}<Row label="HDR" desc={linux ? 'Turns HDR on for the screen. Games that support it look brighter; the desktop can look washed out.' : 'Windows turns HDR on for the screen. Games that support it look brighter; the desktop can look washed out.'} kind="toggle" on={info.hdr.enabled} onchange={v => hdr(!!v)} />{/if}
{#if info}
  {#if linux}<div class="note">{tr('HDR and variable refresh rate are set where the session starts (gamescope --hdr-enabled, --adaptive-sync), so they cannot be switched live here. On Bazzite game mode use its Display settings.')}</div>
  {:else}<Row label="Variable refresh rate" desc="Windows has no documented switch for it. It is in Windows settings, Display, Graphics." kind="button" value="Open" onclick={() => api.perfOpenVrr().catch(e => toast(String(e)))} />{/if}
{/if}

<style>
  .fps { display: flex; flex-direction: column; gap: 2px; padding: 16px 20px; border-radius: 30px; margin: 4px 0 8px; }
  .fps small { font-size: 1rem; font-weight: 560; color: var(--dim); }
  .fps b { font-size: 2.5rem; font-weight: 740; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .fps span { font-size: 0.9375rem; color: var(--dim); }
  .note { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; padding: 4px 18px 10px; }
</style>
