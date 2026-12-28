<script lang="ts">
  // The own backgrounds of a profile: a calm gradient, the player's own picture or the art of the game in focus.
  // Always darkened far enough that text stays readable. Nothing here moves.
  import Art from './Art.svelte'
  import { pv } from './state.svelte'
  import { wallDim } from './wallcontrast'
  import type { Game } from './types'
  let { kind, pal, game }: { kind: string; pal: [string, string, string, string]; game?: Game } = $props()
  const chosen = $derived(parseFloat(pv('wall_dim', '0.3')))
  // game art comes from the web and cannot be measured: it is treated as bright
  const dim = $derived(kind === 'gradient' ? wallDim(chosen - 0.3, 0) : wallDim(chosen, kind === 'picture' ? parseFloat(pv('wall_pic_lum', '1')) : 0.8))
</script>

<div class="own" aria-hidden="true">
  {#if kind === 'picture' && pv('wall_pic')}
    <img src={pv('wall_pic')} alt="" />
  {:else if kind === 'gameart' && game}
    <Art g={game} full />
  {:else}
    <div class="grad" style="--a:{pal[0]}; --b:{pal[1]}; --c:{pal[2]}"></div>
  {/if}
  <div class="dim" style:opacity={Math.max(0, dim)}></div>
</div>

<style>
  .own { position: absolute; inset: 0; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .grad { position: absolute; inset: 0; background: radial-gradient(90% 80% at 85% 8%, color-mix(in srgb, var(--c) 55%, transparent), transparent 70%), radial-gradient(100% 90% at 8% 100%, var(--b), transparent 75%), linear-gradient(160deg, var(--a), color-mix(in srgb, var(--b) 45%, var(--a))); }
  .dim { position: absolute; inset: 0; background: #000; transition: opacity 0.4s; }
</style>
