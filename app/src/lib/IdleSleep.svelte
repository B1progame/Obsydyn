<script lang="ts">
  // The offer after a quiet while. The PC only sleeps when "Sleep now" is pressed.
  import Icon from './Icon.svelte'
  import { closeOv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api } from './api'
  import { tr } from './lang.svelte'
  import { stillHere } from './couch.svelte'
  import { onMount } from 'svelte'

  const stay = () => { stillHere(); closeOv('idlesleep') }
  async function sleep() { stay(); try { await api.power('sleep') } catch (e) { toast(String(e)) } }
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.idlesleep = stay; return () => { delete backHandlers.idlesleep } })
</script>

<div class="is lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Still there?')}>
  <div class="card lg" data-ov>
    <span class="mk lg-orb"><Icon name="moon" size={44} /></span>
    <h1>{tr('Still there?')}</h1>
    <p class="note">{tr('Nothing has happened for a while. Should the PC go to sleep?')}</p>
    <div class="acts">
      <button class="lg-pill pri" data-f data-default onclick={stay}>{tr('Stay awake')}</button>
      <button class="lg-pill" data-f onclick={sleep}>{tr('Sleep now')}</button>
    </div>
  </div>
</div>

<style>
  .is { position: absolute; inset: 0; z-index: 83; display: grid; place-items: center; }
  .card { width: min(720px, 1766.4px); border-radius: 36px; padding: 40px 48px; display: flex; flex-direction: column; align-items: center; gap: 18px; text-align: center; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  h1 { font-size: 2.25rem; font-weight: 760; }
  p { font-size: 1.125rem; color: var(--dim); line-height: 1.45; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin-top: 8px; }
</style>
