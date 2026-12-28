<script lang="ts">
  // For a game Steam does not know: offered only where Steam is installed (addsteam.rs).
  import Row from './Row.svelte'
  import { api } from './api'
  import { app, toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()
  let offered = $state(false)
  $effect(() => { offered = false; const id = g.id; api.steamAddOffered(id).then(v => { if (id === g.id) offered = v }).catch(() => {}) })
  const add = () => api.steamAdd(g.id)
    .then(() => toast(tr(app.platform === 'linux' ? 'Steam was asked to add this game. For a Windows game, also choose Proton for it in its compatibility settings in Steam.' : 'Steam was asked to add this game.'), 9000))
    .catch(e => toast(tr(String(e)), 7000))
</script>

{#if offered}<Row label={tr('Add to Steam')} desc={tr('Steam adds it to your library itself. Obsydyn changes none of Steam\'s files.')} kind="button" value={tr('Add')} onclick={add} />{/if}
