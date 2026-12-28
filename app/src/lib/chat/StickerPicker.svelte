<!-- The stickers in the website's groups, the last used first. What has the focus is shown large; LB and RB
     change the group. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { focusFirst, shoulderHook, backHandlers } from '../nav'
  import { tr } from '../lang.svelte'
  import Keys from '../Keys.svelte'
  import TextCaret from '../TextCaret.svelte'
  import Sticker from './web/stickers/Sticker.svelte'
  import { CATS, findStickers, recent, used } from './web/stickers/cats'
  import { STICKERS, type StickerId } from './web/stickers/ids'
  import { mt } from './web/media/medialang'
  import { tx } from './web/i18n.svelte'

  let { onpick }: { onpick: (id: StickerId) => void } = $props()
  const last = recent()
  const tabs = [...(last.length ? ['recent' as const] : []), ...(Object.keys(CATS) as (keyof typeof CATS)[])]
  let tab = $state<'recent' | keyof typeof CATS>(tabs[0])
  const shown = $derived(tab === 'recent' ? last : CATS[tab])
  let at = $state<StickerId | null>(null)
  const big = $derived(at && shown.includes(at) ? at : shown[0])

  async function change(d: number) {
    tab = tabs[(tabs.indexOf(tab) + d + tabs.length) % tabs.length]
    await tick()
    focusFirst('.cell')
  }
  function pick(id: StickerId) { used(id); onpick(id) }

  let searching = $state(false), query = $state('')
  const found = $derived(query.trim() ? findStickers(query).slice(0, 12) : [])
  function search() { searching = true; query = ''; setTimeout(() => focusFirst('.kb [data-f]'), 60) }
  function done() { searching = false; setTimeout(() => focusFirst('.cell'), 60) }
  // circle steps out of the search before it closes the sheet
  $effect(() => {
    if (!searching) return
    const before = backHandlers.friends
    backHandlers.friends = done
    return () => { backHandlers.friends = before }
  })
  onMount(() => {
    const before = shoulderHook.fn, over = shoulderHook.over
    shoulderHook.fn = d => { change(d); return true }
    shoulderHook.over = true
    return () => { shoulderHook.fn = before; shoulderHook.over = over }
  })
</script>

{#if searching}
  <div class="find lg-field"><TextCaret value={query} placeholder="Search stickers" /></div>
  <div class="stickers found">
    {#each found as id (id)}
      <button class="cell" data-f aria-label={tx(...STICKERS[id])} onclick={() => pick(id)}><Sticker {id} size={104} /></button>
    {:else}
      {#if query.trim()}<p class="none">{tr('No sticker fits.')}</p>{/if}
    {/each}
  </div>
  <Keys bind:value={query} onenter={() => focusFirst('.found .cell')} max={24} phone={false} />
  <button class="lg-pill sm quiet" data-f onclick={done}>{tr('All stickers')}</button>
{:else}
<div class="big" aria-hidden="true">{#key big}<Sticker id={big} size={150} />{/key}</div>
<div class="tabs" role="group">
  {#each tabs as t (t)}
    <button class="lg-pill sm" class:quiet={tab !== t} class:pri={tab === t} data-f aria-pressed={tab === t} onclick={() => (tab = t)}>{mt('gif.cat.' + t)}</button>
  {/each}
  <button class="lg-pill sm quiet" data-f onclick={search}>{tr('Search')}</button>
</div>
<div class="stickers">
  {#each shown as id, i (id)}
    <button class="cell" data-f data-default={i === 0 ? '' : undefined} aria-label={tx(...STICKERS[id])} onfocus={() => (at = id)} onpointerenter={() => (at = id)} onclick={() => pick(id)}><Sticker {id} size={104} /></button>
  {/each}
</div>
{/if}

<style>
  .big { display: flex; justify-content: center; flex: none; height: 190px; }
  .tabs { display: flex; gap: 8px; }
  .find { min-height: 66px; padding-top: 12px; padding-bottom: 12px; flex: none; }
  .stickers.found { min-height: 160px; max-height: 320px; overflow-y: auto; }
  .none { grid-column: 1 / -1; color: var(--faint); text-align: center; align-self: center; }
  .tabs > button { flex: 1; min-width: 0; }
  .stickers { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); grid-auto-rows: min-content; gap: 10px; min-height: 300px; padding: 6px; }
  .cell { display: grid; justify-items: center; align-content: start; padding: 8px 4px; border: 0; border-radius: 22px; background: rgba(255, 255, 255, 0.05); color: inherit; font: inherit; min-width: 0; }
  .cell[data-f]:focus { box-shadow: 0 0 0 3px #fff; }
  .cell :global(.sticker b) { white-space: normal; text-align: center; line-height: 1.2; }
</style>
