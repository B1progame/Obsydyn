<script lang="ts">
  // Drawn artwork underneath, real artwork (Steam or SteamGridDB) on top once it has loaded.
  // If the real image is missing the drawn one simply stays.
  import { artUrl } from './art'
  import type { Game, Scene } from './types'
  let { g, scene, pal, seed = 1, pos = '60% 50%', full = false }: { g?: Game; scene?: Scene; pal?: [string, string, string, string]; seed?: number; pos?: string; full?: boolean } = $props()
  const url = $derived(g ? artUrl(g.scene, g.palette, g.seed, full ? 'full' : 'tile') : artUrl(scene ?? 'peaks', pal ?? ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], seed, full ? 'full' : 'tile'))
  const real = $derived(full ? (g?.img?.hero ?? g?.img?.tile) : g?.img?.tile)
  // a portrait Steam cover in a square tile: keep its upper part, where the title art usually is
  const realPos = $derived(!full && real?.includes('library_600x900') ? '50% 18%' : full ? pos : '50% 50%')
  let state = $state<'wait' | 'ok' | 'bad'>('wait')
  $effect(() => { real; state = 'wait' })
</script>

<div class="art" style:background-image="url({url})" style:background-position={pos}>
  {#if real && state !== 'bad'}
    <img src={real} alt="" class:on={state === 'ok'} style:object-position={realPos} onload={() => (state = 'ok')} onerror={() => (state = 'bad')} draggable="false" />
  {/if}
</div>

<style>
  .art { position: absolute; inset: 0; background-size: cover; overflow: hidden; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.5s ease; }
  img.on { opacity: 1; }
</style>
