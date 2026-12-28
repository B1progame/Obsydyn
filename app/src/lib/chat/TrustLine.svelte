<!-- The calm line about a new device, and the question before a held message goes out. -->
<script lang="ts">
  import { on, safety } from '../online.svelte'
  import { tr, tf, raw } from '../lang.svelte'
  import { trust, loadTrust, mark, sendAnyway } from './trust.svelte'

  /** the chat that is open, '' on the list */
  let { chat = '' }: { chat?: string } = $props()
  const group = $derived(on.v?.groups?.find(g => g.id === chat))
  const who = $derived(chat ? (group ? group.members.map(m => m.id) : [chat]) : [])
  const news = $derived(who.filter(u => u !== on.v?.me?.id && trust.people[u]?.fresh))
  const nameOf = (u: string) => on.v?.friends.find(f => f.id === u)?.name ?? group?.members.find(m => m.id === u)?.name ?? '?'
  const asking = $derived(trust.ask?.chat === chat ? trust.ask : null)

  $effect(() => {
    void chat; void on.v; void on.messages.length
    void loadTrust()
  })
  function compare() { if (!on.safety) void safety() }
</script>

{#if !chat && trust.own.length}
  <div class="trust" role="status">
    <p>{tf('A new device was added to your account: {0}. If that was not you, remove it on the website.', raw(trust.own.join(', ')))}</p>
    <button class="lg-pill sm quiet" data-f onclick={() => mark('', 'seen')}>{tr('Got it')}</button>
  </div>
{/if}
{#if asking}
  <div class="trust ask" role="alert">
    <p>{tf('You had compared the safety number with {0}. A new device was added since. Send anyway?', raw(asking.who.map(nameOf).join(', ')))}</p>
    {#if !group}<button class="lg-pill sm pri" data-f onclick={compare}>{tr('Compare')}</button>{/if}
    <button class="lg-pill sm quiet" data-f onclick={sendAnyway}>{tr('Send anyway')}</button>
    <button class="lg-pill sm quiet" data-f onclick={() => asking.answer(false)}>{tr('Do not send')}</button>
  </div>
{:else}
  {#each news as u (u)}
    <div class="trust" role="status">
      <p>{tf('{0} has a new device. Compare the safety number if you want to be sure.', raw(nameOf(u)))}</p>
      {#if !group}<button class="lg-pill sm quiet" data-f onclick={compare}>{tr('Compare')}</button>{/if}
      {#if !trust.people[u]?.held}<button class="lg-pill sm quiet" data-f onclick={() => mark(u, 'seen')}>{tr('Got it')}</button>{/if}
    </div>
  {/each}
{/if}

<style>
  .trust { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 18px; border-radius: 18px; background: rgba(0, 0, 0, 0.28); }
  p { margin: 0; flex: 1 1 420px; }
</style>
