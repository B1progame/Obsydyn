<script lang="ts">
  // One press to play this game on another screen: Sunshine runs, then the game starts. Only with Sunshine installed.
  import Row from './Row.svelte'
  import { playGame, toast } from './state.svelte'
  import { api } from './api'
  import type { Game } from './types'
  import { tr } from './lang.svelte'

  let { g }: { g: Game } = $props()
  let found = $state(false), busy = $state(false)
  api.streamState().then(v => (found = v.sunshine)).catch(() => {})
  async function go() {
    if (busy) return
    busy = true
    try { await api.streamStart('sunshine'); toast(tr('Now open Moonlight on the other screen and press Desktop.'), 8000); await playGame(g) }
    catch (e) { toast(String(e)) }
    busy = false
  }
</script>

{#if found && g.installed}
  <Row label="Play on another screen" desc="Starts Sunshine and then this game. It stays in your home network." kind="button" value="Start" onclick={go} />
{/if}
