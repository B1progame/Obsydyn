<script lang="ts">
  // The slowest starts, as far as Obsydyn can see them. Facts only, no promises to speed anything up.
  import { app } from './state.svelte'
  import { api, type StorageOverview } from './api'
  import { tr, tf, raw } from './lang.svelte'

  let list = $state<{ game: string; secs: number[] }[] | null>(null)
  api.bootTimes().then(v => (list = v)).catch(() => (list = []))
  // where each game is and how large it is, from the storage page's own numbers
  let disk = $state<StorageOverview | null>(null)
  api.storageOverview().then(v => (disk = v)).catch(() => {})
  function why(id: string): string[] {
    const g = disk?.games.find(x => x.id === id), d = disk?.drives.find(x => x.name === g?.drive)
    const out: string[] = []
    if (d && d.total && d.free / d.total < 0.1) out.push(tf('Its drive {0} is almost full. Freeing space there can help.', raw(d.name)))
    if (g?.bytes && g.bytes > 60e9) out.push(tf('It is large ({0} GB) and has much to load. On a solid state drive it starts faster than on a hard disk.', Math.round(g.bytes / 1e9)))
    return out
  }
  const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)] ?? 0 }
  const rows = $derived((list ?? []).filter(b => b.secs.length).map(b => {
    const usual = median(b.secs), last = b.secs[b.secs.length - 1]
    return { id: b.game, title: app.games.find(g => g.id === b.game)?.title ?? '', usual, last, history: b.secs.join(' · '), slow: b.secs.length > 2 && last > usual * 1.5 && last - usual >= 10 }
  }).filter(r => r.title).sort((a, b) => b.usual - a.usual).slice(0, 8))
</script>

<p class="note">{tr('Measured for games started through a store link, from the start until the game appears. Other games open their program directly and are not measured.')}</p>
{#each rows as r (r.id)}
  <div class="bt lg-inset quiet" data-f tabindex="-1">
    <b data-raw>{r.title}</b><span>{tf('usually {0} s, last {1} s', r.usual, r.last)}</span>
    <small data-raw>{r.history} s</small>
    {#each why(r.id) as w}<small>{w}</small>{/each}
    {#if r.slow}<small>{tr('The last start was slower than usual. A store update or a full drive can do that.')}</small>{/if}
  </div>
{:else}
  <p class="note">{tr('Nothing measured yet.')}</p>
{/each}
{#if rows.length}<p class="note">{tr('What usually helps: keep the store program running, keep some free space on the drive, and let an update finish before starting.')}</p>{/if}

<style>
  .bt { display: grid; grid-template-columns: 1fr auto; gap: 2px 16px; padding: 12px 18px; border-radius: 20px; }
  .bt small { grid-column: 1 / -1; color: var(--faint); }
  .note { color: var(--dim); font-size: 1.0625rem; margin: 4px 8px; line-height: 1.45; }
</style>
