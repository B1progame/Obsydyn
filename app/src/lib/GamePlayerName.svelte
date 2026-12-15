<script lang="ts">
  // The game page's "Player name": the profile's name set in the game or emulator before it starts, a
  // switch for this game, and an honest line for games whose name comes from a store account.
  import Row from './Row.svelte'
  import { setG, toast, pid, pbool } from './state.svelte'
  import { api, type NameInfo } from './api'
  import { tr } from './lang.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  let info = $state<NameInfo | null>(null)
  async function load() {
    const id = g.id
    const v = await api.playerNameInfo(id, pid()).catch(() => null)
    if (id === g.id) info = v
  }
  $effect(() => { g.id; pbool('pname_use', true); info = null; load() })
  async function toggle(on: boolean) { await setG('pname_game:' + g.id, on ? '' : 'off'); load() }
  async function restore() { try { await api.playerNameRestore(g.id); toast(tr('The original settings file is back')) } catch (e) { toast(String(e)) } load() }
</script>

{#if info && info.kind !== 'none'}
  <div class="sub">{tr('Player name')}</div>
  {#if info.kind === 'account'}
    <Row label={tr(info.sentence)} />
    {#if info.steam_edit}<Row label="Change your Steam name" desc="Opens your Steam profile editor. Obsydyn does not change account names." kind="button" value="Open in Steam" onclick={() => api.playerNameOpenSteam().catch(e => toast(String(e)))} />{/if}
  {:else}
    <Row label="Use my profile name" desc={info.name ? tr('Player name') + ': ' + info.name : tr(info.sentence)} kind="toggle" on={info.game_on} onchange={v => toggle(!!v)} />
    {#if info.name}<Row label={tr(info.sentence)} />{/if}
    {#if !info.profile_on}<Row label="Switched off for this profile in Settings, under Manage my profile." />{/if}
    {#if info.restorable}<Row label="Restore the original name setting" desc="Puts the file back as it was before Obsydyn set the name." kind="button" value="Restore" onclick={restore} />{/if}
  {/if}
{/if}
