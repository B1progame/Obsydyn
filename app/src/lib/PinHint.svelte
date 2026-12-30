<script lang="ts">
  // A parent without a PIN is an open door: one calm line and the way to the PIN. A hint only, nothing is locked.
  import { app, openOv, pid } from './state.svelte'
  import { roleOf } from './roles.svelte'
  import { tr, tf, raw } from './lang.svelte'

  let { ids, center = false }: { ids: number[]; center?: boolean } = $props()
  const open = $derived(app.profiles.find(p => p.id !== null && ids.includes(p.id) && !p.pin && roleOf(p.id) === 'adult'))
  function set() { app.setPinFor = open!.id!; if (!app.ov.includes('who')) openOv('who') }
</script>

{#if open && roleOf(pid()) === 'adult'}
  <div class="ph" class:center>
    <span>{tf('{0} has no PIN, so anyone can answer as this parent.', raw(open.name))}</span>
    <button type="button" class="lg-pill sm" data-f onclick={set}>{tr('Set a PIN')}</button>
  </div>
{/if}

<style>
  .ph { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 8px 6px 14px; color: var(--dim); font-size: 0.9375rem; }
  .center { justify-content: center; margin: 8px 4px; }
  .ph span { min-width: 0; overflow-wrap: anywhere; }
</style>
