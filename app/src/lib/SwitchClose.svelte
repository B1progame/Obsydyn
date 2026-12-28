<script lang="ts">
  // Another player was picked while a game is running: close that game cleanly first, then switch.
  import Icon from './Icon.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { backHandlers } from './nav'
  import { sw, stay, closeGames, forceClose } from './switcher.svelte'
  const c = $derived(sw.closing)
  const names = $derived(c ? c.games.map(g => g.title).join(', ') : '')
  $effect(() => { backHandlers.switchclose = stay; return () => { delete backHandlers.switchclose } })
</script>

{#if c}
  <div class="sc" data-ov role="dialog" aria-modal="true" aria-label={tr('Close the game first')}>
    <span class="orb"><Icon name={c.stage === 'closing' ? 'refresh' : 'swap'} size={34} sw={1.4} /></span>
    <div class="h1">{c.stage === 'closing' ? tr('Closing the game') : tr('Close the game first')}</div>
    <div class="sub">
      {#if c.stage === 'ask'}{tf('{0} is still running. Obsydyn closes it the polite way, so it can save, and then {1} signs in.', names, raw(c.name))}
      {:else if c.stage === 'closing'}{tf('Waiting for {0} to save and close.', names)}
      {:else}{tf('{0} does not close. You can end it now, but unsaved progress is lost.', names)}{/if}
    </div>
    <div class="acts">
      {#if c.stage === 'ask'}
        <button class="lg-pill pri" data-f data-default onclick={closeGames}><Icon name="check" size={24} />{tr('Close game and switch')}</button>
        <button class="lg-pill" data-f onclick={stay}>{tr('Stay with this player')}</button>
      {:else if c.stage === 'stuck'}
        <button class="lg-pill pri" data-f data-default onclick={forceClose}><Icon name="power" size={24} />{tr('End the game now')}</button>
        <button class="lg-pill" data-f onclick={stay}>{tr('Keep waiting')}</button>
      {:else}
        <button class="lg-pill" data-f data-default onclick={stay}>{tr('Cancel')}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .sc { position: absolute; inset: 0; z-index: 90; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; padding: 0 115.2px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .orb { width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.08); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); }
  .h1 { font-size: 2.6rem; line-height: 1.15; text-align: center; max-width: 1000px; text-wrap: balance; }
  .sub { font-size: 1.25rem; line-height: 1.45; text-align: center; max-width: 720px; color: var(--lg-sub); overflow-wrap: anywhere; text-wrap: balance; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; margin-top: 10px; }
  @media (prefers-reduced-motion: reduce) { .sc { animation: none; } }
</style>
