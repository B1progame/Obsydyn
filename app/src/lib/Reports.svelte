<script lang="ts">
  // The one-time question about anonymous reports, and the view of exactly what a report holds.
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { gs, setG, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { ask = false, onclose }: { ask?: boolean; onclose: () => void } = $props()
  let preview = $state<string | null>(null)

  export async function choose(on: boolean) {
    await setG('telemetry', on ? 'on' : 'off')
    if (on) api.telemetryTick().catch(() => {})
    toast(on ? 'Thank you. A report is sent once a week.' : 'No reports are sent')
    onclose()
  }
  async function show() { preview = await api.telemetryPreview().catch(e => String(e)); setTimeout(() => focusFirst(), 60) }
  $effect(() => { if (!ask) show() })
  $effect(() => {
    backHandlers._page = () => (ask && preview !== null ? (preview = null) : onclose())
    return () => { delete backHandlers._page }
  })
</script>

<div class="rp" data-ov>
  <div class="panel glass">
    <div class="h2">Help Obsydyn support more launchers</div>
    <div class="lead">Once a week Obsydyn can send which launchers it found on this PC and how many of their games it can start. No names, no game titles, no folders, no account and no ID. You can change this any time in Settings, About.</div>
    {#if preview !== null}<pre class="pv scroll">{preview}</pre>{/if}
    <div class="acts">
      {#if ask}
        <button class="btn primary" data-f data-default onclick={() => choose(true)}><Icon name="check" size={22} />Send anonymous reports</button>
        <button class="btn" data-f onclick={() => choose(false)}>No thanks</button>
        {#if preview === null}<button class="btn" data-f onclick={show}><Icon name="eye" size={22} />See what is sent</button>{/if}
      {:else}
        <button class="btn primary" data-f data-default onclick={onclose}>Close</button>
        <span class="state">Reports are {gs('telemetry', '') === 'on' ? 'on' : 'off'}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .rp { position: absolute; inset: 0; z-index: 68; background: rgba(4, 5, 9, 0.66); backdrop-filter: blur(22px); display: grid; place-items: center; }
  .panel { width: 1120px; max-height: 960px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 20px; }
  .pv { margin: 0; max-height: 440px; overflow: auto; border-radius: 22px; background: rgba(0, 0, 0, 0.35); border: 1px solid var(--line); padding: 20px 24px; font: 1rem/1.45 ui-monospace, 'Cascadia Mono', Consolas, monospace; color: var(--dim); }
  .acts { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
  .state { color: var(--faint); font-weight: 600; margin-left: 8px; }
</style>
