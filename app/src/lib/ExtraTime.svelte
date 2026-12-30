<script lang="ts">
  // Extra time today: the parent PIN first, then 15, 30 or 60 minutes. The app adds it and counts it.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { app, closeOv, toast, pid, playGame } from './state.svelte'
  import { api } from './api'
  import { askParent, extra, lockText } from './parent.svelte'
  import { refreshFam } from './playing.svelte'
  import { backHandlers } from './nav'
  import { focusFirst } from './nav'
  import { onMount } from 'svelte'

  let pin = $state<string | null>(null)
  onMount(async () => {
    const p = await askParent('Parent PIN', pid())
    if (p === null) { close(); return }
    pin = p
    setTimeout(() => focusFirst('[data-default]'), 60)
  })
  function close() { extra.retry = null; extra.again = null; closeOv('extra') }
  async function add(min: number) {
    const r = await api.familyExtra(pid(), min, pin ?? '')
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return }
    await refreshFam(); app.warn = null
    toast(`${min} minutes added`, 3600, 'family')
    const g = extra.retry, again = extra.again; close()
    if (g) playGame(g, false, pin ?? undefined)
    else again?.()
  }
  $effect(() => { backHandlers.extra = close; return () => { delete backHandlers.extra } })
</script>

{#if pin !== null}
  <Sheet eyebrow="Family" title="Add time for today" sub={pin ? 'Extra time counts only for today. The parent PIN was accepted.' : 'Extra time counts only for today.'} z={85}>
    {#snippet mark()}<Icon name="clock" size={54} />{/snippet}
    {#snippet actions()}
      <button class="lg-pill" data-f data-default onclick={() => add(15)}>15 minutes</button>
      <button class="lg-pill" data-f onclick={() => add(30)}>30 minutes</button>
      <button class="lg-pill" data-f onclick={() => add(60)}>60 minutes</button>
      <button class="lg-pill quiet" data-f onclick={close}>Cancel</button>
    {/snippet}
  </Sheet>
{/if}
