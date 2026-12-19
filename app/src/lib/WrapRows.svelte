<script lang="ts">
  // One glass panel of rows: a number, a picture (a game's cover, a medal or nothing), a name, a value and a bar.
  // Used by the top games, the nearly finished games, the stores and more. Rows come in one after the other.
  import WrapCover from './WrapCover.svelte'
  import WrapMedal from './WrapMedal.svelte'
  import type { Game } from './types'
  export type Row = { num?: string | number; game?: Game; tier?: 'platinum' | 'gold' | 'silver' | 'bronze'; icon?: string; title: string; sub?: string; value?: string; frac?: number }
  let { rows, delay = 3, low = false }: { rows: Row[]; delay?: number; low?: boolean } = $props()
</script>

<div class="panel" class:low class:dense={rows.length >= 5} role="list">
  {#each rows as r, i}
    <div class="row rise" role="listitem" style:--i={delay + i}>
      {#if r.num !== undefined}<span class="num lg-num">{r.num}</span>{/if}
      {#if r.game}<span class="cv"><WrapCover g={r.game} ratio={1} /></span>
      {:else if r.tier}<WrapMedal tier={r.tier} icon={r.icon} size={96} />{/if}
      <span class="tx">
        <b>{r.title}</b>
        {#if r.sub}<span class="sub">{r.sub}</span>{/if}
        {#if r.value}<span class="val lg-num">{r.value}</span>{/if}
        {#if r.frac !== undefined}<span class="meter" aria-hidden="true"><i style:--w="{Math.max(2, Math.min(100, r.frac * 100))}%"></i></span>{/if}
      </span>
    </div>
  {/each}
</div>

<style>
  .panel { display: flex; flex-direction: column; gap: 22px; padding: 38px 44px; border-radius: 56px; width: 100%; max-width: 760px; background: linear-gradient(160deg, rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.04) 46%, rgba(255, 255, 255, 0.07)), rgba(12, 15, 26, 0.5); box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.34), inset 0 0 0 1.5px rgba(255, 255, 255, 0.12), 0 40px 90px rgba(0, 0, 0, 0.5); -webkit-backdrop-filter: blur(30px) saturate(1.5); backdrop-filter: blur(30px) saturate(1.5); }
  .panel.dense { gap: 12px; padding: 26px 40px; }
.dense .cv { width: 88px; height: 88px; border-radius: 22px; }
.dense .tx { gap: 2px; }
.dense .tx b { font-size: 32px; }
.dense .sub { font-size: 22px; }
.dense .val { font-size: 24px; }
.dense .meter { margin-top: 4px; }
.panel.low { -webkit-backdrop-filter: none; backdrop-filter: none; background: rgba(14, 17, 28, 0.86); }
  .row { display: flex; align-items: center; gap: 24px; min-width: 0; }
  .num { width: 46px; font-size: 40px; font-weight: 800; color: rgba(244, 246, 251, 0.62); text-align: center; flex: none; }
  .cv { position: relative; width: 104px; height: 104px; border-radius: 26px; overflow: hidden; flex: none; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5), inset 0 0 0 1.5px rgba(255, 255, 255, 0.2); }
  .tx { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
  .tx b { font-size: 36px; font-weight: 740; letter-spacing: -0.02em; line-height: 1.1; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .sub { font-size: 24px; color: rgba(244, 246, 251, 0.78); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .val { font-size: 28px; font-weight: 650; color: var(--wt); }
  .meter { display: block; height: 9px; border-radius: 5px; background: rgba(255, 255, 255, 0.14); overflow: hidden; margin-top: 6px; }
  .meter i { display: block; height: 100%; width: var(--w); border-radius: 5px; background: linear-gradient(90deg, color-mix(in srgb, var(--wa) 70%, #fff), var(--wa)); transform-origin: left; animation: wr-meter 1.1s calc(var(--i) * 110ms + 700ms) var(--ease) both; }
  @keyframes wr-meter { from { transform: scaleX(0); } to { transform: none; } }
  @media (prefers-reduced-motion: reduce) { .meter i { animation: none; } }
</style>
