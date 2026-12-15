<script lang="ts">
  // The game page's "Game language": follow Obsydyn's language (default), leave the game alone, or pick one.
  // Steam games: the store's languages and Steam's own properties window. Other games: only what the
  // verified database knows (settings file, launch argument), with a restore for the settings file.
  import Row from './Row.svelte'
  import { setG, toast } from './state.svelte'
  import { api, type LangInfo, type SteamLangInfo } from './api'
  import { tr } from './lang.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  let info = $state<LangInfo | null>(null)
  let steam = $state<SteamLangInfo | null>(null)
  let busy = $state(false)
  // a language waiting for the person's yes to close Steam (null: a reset)
  let closing = $state<{ lang: string | null } | null>(null)
  async function load() {
    const id = g.id
    const v = await api.langInfo(id).catch(() => null)
    if (id !== g.id) return
    info = v
    if (v?.steam_app) loadSteam()
  }
  async function loadSteam() { const id = g.id; const v = await api.steamLangInfo(id).catch(() => null); if (id === g.id) steam = v }
  async function setSteam(lang: string | null, confirmed: boolean) {
    if (busy) return
    busy = true
    try {
      const r = lang ? await api.steamLangSet(g.id, lang, confirmed) : await api.steamLangReset(g.id, confirmed)
      if (r.status === 'needs_close') closing = { lang }
      else { closing = null; if (r.message) toast(tr(r.message), 7000) }
    } catch (e) { toast(String(e)) }
    busy = false
    loadSteam()
  }
  $effect(() => { g.id; info = null; steam = null; closing = null; load() })
  async function choose(v: string) { await setG('glang:' + g.id, v === 'follow' ? '' : v); load() }
  async function restore() { try { await api.langRestore(g.id); toast(tr('The original settings file is back')) } catch (e) { toast(String(e)) } load() }
  const opts = $derived(info ? [{ v: 'follow', l: tr("Follow Obsydyn's language") }, { v: 'off', l: tr('Leave the game as it is') }, ...info.languages.map(l => ({ v: l.code, l: l.name }))] : [])
</script>

{#if info && info.method !== 'none' && !(info.method === 'steam' && (!steam || steam.emu))}
  <div class="sub">{tr('Game language')}</div>
  {#if info.method === 'steam' && info.steam_app}
    {#if steam && !steam.emu}
      {#if steam.manifest && steam.available.length}
        <Row label="Language in Steam" desc={(steam.current ? tr('Now: ') + (steam.available.find(l => l.api === steam!.current)?.label ?? steam.current) + '. ' : '') + tr('Changes text and voice. Steam downloads the files of a new language itself if they are missing.')} kind="cycle" value={steam.current ?? ''} options={steam.available.map(l => ({ v: l.api, l: l.label }))} disabled={busy} onchange={v => setSteam(String(v), false)} />
        {#if steam.backup}<Row label="Back to the Steam default" desc="Puts the manifest back as it was before Obsydyn changed the language." kind="button" value="Restore" disabled={busy} onclick={() => setSteam(null, false)} />{/if}
        {#if closing}
          <Row label="Steam will close briefly to switch the language." desc="Steam rewrites this setting while it runs, so it is closed cleanly, changed, and started again. Close Obsydyn's game first if it is running." kind="button" value="Close Steam and switch" disabled={busy} onclick={() => setSteam(closing!.lang, true)} />
          <Row label="Not now" kind="button" value="Cancel" onclick={() => (closing = null)} />
        {/if}
      {:else}
        <Row label="Change the language in Steam" desc="Obsydyn could not edit this game's Steam settings, so it opens the game in Steam: Properties, then Language." kind="button" value="Open in Steam" onclick={() => api.langOpenSteam(info!.steam_app!).catch(e => toast(String(e)))} />
      {/if}
    {/if}
  {:else if info.method === 'hint'}
    <Row label="Game language" desc={tr(info.sentence) + (info.detail ? ' ' + tr(info.detail) : '')} />
  {:else}
    <Row label="Game language" desc="Applied before the game starts. Follow Obsydyn uses the language you chose for Obsydyn." kind="cycle" value={info.chosen || 'follow'} options={opts} onchange={v => choose(String(v))} />
    <Row label={tr(info.sentence)} desc={info.detail ? tr(info.detail) : ''} />
    {#if info.refused}<Row label={tr(info.refused)} />{/if}
    {#if info.restorable}<Row label="Restore the game's original settings file" desc="Puts the whole file back as it was before Obsydyn changed it." kind="button" value="Restore" onclick={restore} />{/if}
  {/if}
{/if}
