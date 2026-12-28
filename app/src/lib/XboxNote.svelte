<script lang="ts">
  // Why a Steam game shows Xbox buttons for a PlayStation controller, and the Steam pages that change it.
  // Obsydyn only opens the pages; it never edits Steam's settings.
  import Row from './Row.svelte'
  import { app, toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import { api } from './api'

  let { steamId }: { steamId: string } = $props()
  const open = (u: string) => api.openUrl(u).catch(e => toast(String(e)))
</script>

<Row label="Xbox buttons instead of PlayStation?" desc="Steam Input shows your controller to a game as an Xbox controller. In the game's Properties, under Controller, choose Disable Steam Input." kind="button" value="Open" onclick={() => open('steam://gameproperties/' + steamId)} />
<Row label="PlayStation controllers in Steam" desc="The switch for all games is in Steam's settings, under Controller" kind="button" value="Open" onclick={() => open('steam://open/settings')} />
<div class="lead">{tr('Only a game that reads a PlayStation controller itself then shows its buttons. The same applies to a start without Steam.')}</div>
{#if app.platform === 'linux'}<div class="lead">{tr('In Game Mode: open the game in Steam, then the gear, Properties, Controller.')}</div>{/if}
{#if steamId === '367520'}<div class="lead">{tr('Hollow Knight has its own PlayStation buttons. Rumble needs the cable.')}</div>{/if}

<style>
  .lead { font-size: 1rem; color: var(--faint); margin: 0 4px; }
</style>
