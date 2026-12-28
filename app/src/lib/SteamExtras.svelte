<script lang="ts">
  // A Steam game's Workshop (read from Steam's own local files) and the start options its developer
  // shipped. Subscribing and unsubscribing happen in Steam; Obsydyn never downloads Workshop files.
  import Row from './Row.svelte'
  import { api, type WorkshopInfo, type StartOption } from './api'
  import { gs, setG, playGame, toast } from './state.svelte'
  import { tr, tf, locale } from './lang.svelte'
  import type { Game } from './types'

  let { g, steamId }: { g: Game; steamId: string } = $props()

  let ws = $state<WorkshopInfo | null>(null)
  let opts = $state<StartOption[]>([])
  let busy = $state(false)
  const LIMIT = 40

  function size(b: number) {
    if (b >= 1e9) return (b / 1e9).toFixed(1) + ' GB'
    if (b >= 1e6) return Math.round(b / 1e6) + ' MB'
    if (b >= 1e3) return Math.round(b / 1e3) + ' KB'
    return b > 0 ? b + ' B' : ''
  }
  const day = (s: number) => (s > 0 ? new Date(s * 1000).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '')

  async function readWorkshop(id: string) {
    const r = await api.steamWorkshop(id).catch(() => null)
    if (id === steamId) ws = r
  }
  $effect(() => {
    const id = steamId
    ws = null; opts = []
    readWorkshop(id)
    api.steamStartOptions(id, document.documentElement.lang || 'en').then(v => { if (id === steamId) opts = v }).catch(() => {})
  })
  async function refresh() {
    busy = true
    await readWorkshop(steamId)
    busy = false
    toast(tr('Workshop list read again'))
  }
  const open = (kind: 'browse' | 'item', id: string) => api.steamWorkshopOpen(kind, id).catch(e => toast(String(e)))

  const key = $derived('steamopt:' + g.id)
  const chosen = $derived(gs(key, ''))
  async function choose(v: string | boolean | number) { await setG(key, String(v)); toast(v === '' ? tr('Play starts the game as usual') : tr('Play now starts this option')) }
  // starts one option now; the person's default stays as it was
  async function startNow(o: StartOption) {
    const prev = gs(key, '')
    await setG(key, String(o.index))
    try { await playGame(g) } finally { await setG(key, prev) }
  }
  const shown = $derived(ws ? ws.items.slice(0, LIMIT) : [])
</script>

{#if ws?.available}
  <div class="sub">Workshop</div>
  {#if ws.pending}<Row label="Steam has Workshop downloads waiting" desc="Open Steam to let them finish before you press Play, so the mods are ready." icon="download" />{/if}
  <Row label="Browse the Workshop" desc="Opens this game's Workshop in Steam. Subscribe and unsubscribe there; Steam downloads the files." kind="button" value="Open in Steam" onclick={() => open('browse', steamId)} />
  <Row label="Read the list again" desc="After you come back from Steam" kind="button" value={busy ? 'Reading…' : 'Refresh'} icon="refresh" disabled={busy} onclick={refresh} />
  {#if !ws.items.length}
    <div class="lead">No Workshop items are installed for this game.</div>
  {:else}
    <Row label={ws.items.length === 1 ? tf('{0} item', String(ws.items.length)) : tf('{0} items', String(ws.items.length))} desc={[size(ws.size_on_disk), ws.last_updated ? tr('Steam updated them') + ' ' + day(ws.last_updated) : ''].filter(Boolean).join(' · ')} />
    {#each shown as it (it.id)}
      <Row label={it.title || tr('Workshop item') + ' ' + it.id} desc={[size(it.size), it.updated ? tr('Updated') + ' ' + day(it.updated) : '', it.pending ? tr('Update waiting in Steam') : ''].filter(Boolean).join(' · ')} kind="button" value="Open in Steam" onclick={() => open('item', it.id)} />
    {/each}
    {#if ws.items.length > LIMIT}<div class="lead">{ws.items.length - LIMIT} {tr('more items. See them all in Steam.')}</div>{/if}
  {/if}
{/if}

{#if opts.length > 1}
  <div class="sub">Start options</div>
  <div class="lead">Shipped by the game's developer. Steam starts the game with the one you pick.</div>
  <Row label="Play starts" desc="What the Play button does for this game" kind="cycle" value={chosen} options={[{ v: '', l: tr('The usual start') }, ...opts.map(o => ({ v: String(o.index), l: o.label }))]} onchange={choose} />
  {#each opts as o (o.index)}
    <Row label={o.label} desc={o.detail + (chosen === String(o.index) ? ' · ' + tr('Used by Play') : '')} kind="button" value="Start" onclick={() => startNow(o)} />
  {/each}
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1rem; color: var(--faint); margin: 0 4px; }
</style>
