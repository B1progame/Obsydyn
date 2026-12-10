<script lang="ts">
  import Cards from './Cards.svelte'
  import type { Card, Pal } from './catalog'
  import { app, toast } from './state.svelte'
  import { api } from './api'
  // Live from Modrinth's public API: the most downloaded projects of each kind. Picking one opens it in
  // the Modrinth App when installed (modpacks), otherwise on modrinth.com, where it installs.
  const KINDS: [string, string][] = [['Mods', 'mod'], ['Modpacks', 'modpack'], ['Shaders', 'shader'], ['Resource packs', 'resourcepack']]
  const PAL: Pal[] = [['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1'], ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc']]
  let tab = $state('Mods')
  let items = $state<Card[]>([])
  let phase = $state<'load' | 'ok' | 'fail'>('load')
  const dl = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n)
  $effect(() => {
    const kind = KINDS.find(k => k[0] === tab)![1]
    phase = 'load'
    const ctl = new AbortController()
    fetch('https://api.modrinth.com/v2/search?limit=18&index=downloads&facets=' + encodeURIComponent(`[["project_type:${kind}"]]`), { signal: ctl.signal })
      .then(r => r.json())
      .then(j => { items = (j.hits as any[]).map((h, i) => ({ id: h.slug, title: h.title, sub: `${String(h.description).slice(0, 56)} · ${dl(h.downloads)}`, scene: 'blocks' as const, pal: PAL[i % 4], seed: 5 + i * 9, img: h.gallery?.[0] || h.icon_url || undefined, url: `https://modrinth.com/${kind}/${h.slug}`, store: kind })); phase = 'ok' })
      .catch(() => { if (!ctl.signal.aborted) phase = 'fail' })
    return () => ctl.abort()
  })
  function pick(c: Card) {
    const link = c.store === 'modpack' && app.games.some(g => g.native_id === 'app:modrinth') ? `modrinth://modpack/${c.id}` : c.url!
    api.openUrl(link).then(() => toast(link.startsWith('modrinth://') ? `${c.title} opens in the Modrinth App` : `${c.title} opens on modrinth.com`)).catch(e => toast(String(e)))
  }
</script>

<section class="pg scroll">
  <div class="lead">The most downloaded mods, modpacks, shaders and resource packs on Modrinth, live. Modpacks open in the Modrinth App when it is installed.</div>
  <div class="bar">{#each KINDS as k}<button class="chip plain" class:on={tab === k[0]} data-f onclick={() => (tab = k[0])}>{k[0]}</button>{/each}</div>
  {#if phase === 'load'}<div class="lead">Loading from Modrinth…</div>
  {:else if phase === 'fail'}<div class="lead">Modrinth could not be reached. Check the internet connection.</div>
  {:else}<Cards items={items} onpick={pick} />{/if}
</section>
