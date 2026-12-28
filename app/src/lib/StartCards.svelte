<script lang="ts">
  // Two calm cards: "Starting X" a few seconds after boot, and "Game ended, played 42 min".
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { tf } from './lang.svelte'
  import { t } from './i18n'
  import { app, hasOv, byId } from './state.svelte'
  import { backHandlers } from './nav'
  import { st, bootNow, bootStay, endedText } from './start.svelte'
  import CloudChip from './CloudChip.svelte'
  const g = $derived(st.boot ? byId(st.boot.id) : undefined)
  $effect(() => { if (!hasOv('bootgame')) return; backHandlers.bootgame = bootStay; return () => { delete backHandlers.bootgame } })
</script>

{#if hasOv('bootgame') && st.boot && g}
  <Sheet eyebrow={t('Starting with the PC')} title={tf('Starting {0}', g.title)} sub={tf('{0} s. Press [b] to stay on Home.', st.boot.left)} z={86}>
    {#snippet mark()}<Icon name="play" size={54} />{/snippet}
    {#snippet actions()}
      <button class="lg-pill pri" data-f data-default onclick={bootNow}>{t('Start now')}</button>
      <button class="lg-pill quiet" data-f onclick={bootStay}>{t('Stay on Home')}</button>
    {/snippet}
  </Sheet>
{/if}

{#if st.ended && !app.running.length}
  <div class="end lg" role="status"><span class="ic"><Icon name="clock" size={26} /></span><span class="tx"><b>{st.ended.title}</b><small>{endedText()}</small></span>{#if st.ended.id}<CloudChip id={st.ended.id} />{/if}</div>
{/if}

<style>
  .end { --lg-base: rgba(14, 15, 18, 0.88); position: absolute; left: 50%; bottom: 52px; transform: translateX(-50%); z-index: 89; display: flex; align-items: center; gap: 18px; padding: 16px 34px 16px 18px; border-radius: 46px; pointer-events: none; max-width: min(720px, calc(1920px - 96px)); animation: in 0.6s var(--spring); --lg-shadow: 0 18px 44px -10px rgba(0, 0, 0, 0.55); }
  .ic { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(120% 120% at 30% 15%, color-mix(in srgb, var(--ac) 45%, rgba(255, 255, 255, 0.35)), color-mix(in srgb, var(--ac) 22%, transparent)); }
  .tx { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .tx b, .tx small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ic { flex: none; }
  b { font-size: 1.25rem; font-weight: 650; }
  small { font-size: 1.05rem; color: var(--ink); opacity: 0.88; }
  @keyframes in { from { opacity: 0; transform: translate(-50%, 20px) scale(0.96); } }
</style>
