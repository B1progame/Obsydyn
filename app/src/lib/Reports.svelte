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
  const on = $derived(gs('telemetry', '') === 'on')
</script>

<div class="rp lg-scrim">
  <div class="panel lg" data-ov>
    <header class="lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name="shield" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-title">Help Obsydyn support more launchers</div>
        <div class="lg-sub">Once a week, and nothing that says who you are.</div>
      </div>
    </header>
    <div class="cols">
      <div class="col lg-inset lg-rise" style:--i="1">
        <div class="lg-cap">Sent once a week</div>
        <div class="line"><span class="mk ok"><Icon name="check" size={20} sw={2} /></span>Which launchers were found on this PC</div>
        <div class="line"><span class="mk ok"><Icon name="check" size={20} sw={2} /></span>How many of their games Obsydyn can start</div>
      </div>
      <div class="col lg-inset quiet lg-rise" style:--i="2">
        <div class="lg-cap">Never sent</div>
        <div class="line"><span class="mk"><Icon name="x" size={20} sw={2} /></span>Names, game titles or folders</div>
        <div class="line"><span class="mk"><Icon name="x" size={20} sw={2} /></span>An account or an ID</div>
      </div>
    </div>
    {#if preview !== null}
      <div class="pvw lg-rise" style:--i="3">
        <div class="lg-cap">This is exactly what a report holds</div>
        <pre class="pv scroll">{preview}</pre>
      </div>
    {/if}
    <div class="lg-sub note lg-rise" style:--i="4">You can change this any time in Settings, About.</div>
    <div class="acts">
      {#if ask}
        <button class="lg-pill pri" data-f data-default onclick={() => choose(true)}><Icon name="check" size={24} />Send anonymous reports</button>
        <button class="lg-pill sm" data-f onclick={() => choose(false)}>No thanks</button>
        {#if preview === null}<button class="lg-pill sm quiet" data-f onclick={show}><Icon name="eye" size={22} />See what is sent</button>{/if}
      {:else}
        <button class="lg-pill pri" data-f data-default onclick={onclose}>Close</button>
        <span class="state lg-inset quiet" class:on><span class="mk" class:ok={on}><Icon name={on ? 'check' : 'x'} size={18} sw={2} /></span>Reports are {on ? 'on' : 'off'}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .rp { z-index: 68; }
  .panel { width: 1120px; max-height: 980px; padding: 44px 52px 40px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .ttl .lg-title { font-size: 2rem; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .col { display: flex; flex-direction: column; gap: 14px; padding: 24px 28px 26px; }
  .line { display: flex; align-items: center; gap: 14px; font-size: 1.1875rem; line-height: 1.35; }
  .col.quiet .line { color: var(--dim); }
  .mk { flex: none; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; color: var(--dim); background: rgba(255, 255, 255, 0.08); }
  .mk.ok { color: var(--lg-ok); background: color-mix(in srgb, var(--lg-ok) 16%, transparent); }
  .pvw { display: flex; flex-direction: column; gap: 12px; }
  .pv { margin: 0; max-height: 300px; overflow: auto; border-radius: 26px; background: rgba(0, 0, 0, 0.26); box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.35), inset 0 -1px 0 rgba(255, 255, 255, 0.12); padding: 20px 26px; font: 1rem/1.5 ui-monospace, 'Cascadia Mono', Consolas, monospace; color: var(--ink); }
  .note { margin-top: -6px; }
  .acts { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; padding-top: 24px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .state { display: inline-flex; align-items: center; gap: 12px; height: 56px; padding: 0 24px 0 14px; border-radius: 999px; margin-left: auto; font-weight: 620; font-size: 1.125rem; color: var(--dim); }
  .state.on { color: var(--ink); }
</style>
