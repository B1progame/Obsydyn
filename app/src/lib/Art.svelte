<script lang="ts">
  import { artUrl } from './art'
  import type { Game, Scene } from './types'
  let { g, scene, pal, seed = 1, pos = '60% 50%', full = false }: { g?: Game; scene?: Scene; pal?: [string, string, string, string]; seed?: number; pos?: string; full?: boolean } = $props()
  const url = $derived(g ? artUrl(g.scene, g.palette, g.seed, full ? 'full' : 'tile') : artUrl(scene ?? 'peaks', pal ?? ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], seed, full ? 'full' : 'tile'))
</script>

<div class="art" style:background-image="url({url})" style:background-position={pos}></div>

<style>
  .art { position: absolute; inset: 0; background-size: cover; }
</style>
