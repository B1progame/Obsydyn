<script lang="ts">
  // Settings: ad blocking in Obsydyn's browser. One switch for all, one for each blocker, and an
  // update for the downloaded filter lists.
  import Row from './Row.svelte'
  import { api, type AdList } from './api'
  import { setG, toast } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { adsOn, blockerOn } from './web.svelte'

  let lists = $state<AdList[]>([])
  let busy = $state(false)
  const load = () => api.adsLists().then(l => (lists = l)).catch(() => {})
  $effect(() => { load() })

  const YT = { id: 'youtube', name: 'YouTube ads', about: "Removes the ads from YouTube's player and its TV view, also in embedded videos" }
  const rows = $derived<(Omit<AdList, 'updated' | 'bytes'> & { updated?: number | null })[]>([...lists, YT])
  const flip = (k: string, now: boolean) => async (v: unknown) => { await setG(k, String(v ?? !now)) }

  function when(t: number | null | undefined) {
    if (t === undefined) return ''
    if (!t) return tr('Not downloaded yet')
    const d = Math.floor((Date.now() / 1000 - t) / 86400)
    return d <= 0 ? tr('Updated today') : d === 1 ? tr('Updated yesterday') : tf('Updated {0} days ago', d)
  }
  async function update() {
    if (busy) return
    busy = true
    try { const n = await api.adsUpdate(); toast(tf('{0} lists updated', n)); await load() } catch (e) { toast(String(e)) }
    busy = false
  }
</script>

<Row label="Block ads" desc="In every site and web app Obsydyn opens, including the windows they open. Each blocker below can be switched off on its own." kind="toggle" on={adsOn()} onchange={flip('web_ads', adsOn())} />
{#if adsOn()}
  {#each rows as r (r.id)}
    <Row label={r.name} desc={`${tr(r.about)}${r.updated !== undefined ? '. ' + when(r.updated) : ''}`} kind="toggle" on={blockerOn(r.id)} onchange={flip('web_ad_' + r.id, blockerOn(r.id))} />
  {/each}
  <Row label="Update lists" desc="Downloads the newest filter lists. They are fetched the first time a site opens, and are not part of Obsydyn." kind="button" value={busy ? 'Updating...' : 'Update'} onclick={update} />
{/if}
