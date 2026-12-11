<script lang="ts">
  import { locale } from './lang.svelte'
  import Icon from './Icon.svelte'
  import { shots, loadShots, capture, toast } from './state.svelte'
  import { api, type Shot } from './api'
  import { backHandlers } from './nav'
  let view = $state<Shot | null>(null)
  let full = $state('')
  const when = (ts: number) => new Date(ts).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
  $effect(() => { loadShots() })
  $effect(() => { if (!view) return; backHandlers._page = () => (view = null); return () => { delete backHandlers._page } })
  async function open(c: Shot) { view = c; full = ''; full = await api.screenshotImage(c.path).catch(() => c.thumb) }
  async function del(c: Shot) {
    try { await api.deleteScreenshot(c.path); await loadShots(); view = null; toast('Deleted') } catch (e) { toast(String(e)) }
  }
</script>

<section class="pg scroll">
  <div class="bar">
    <button class="btn" data-f data-default onclick={() => capture()}><Icon name="camera" size={24} />Take screenshot</button>
    <button class="btn" data-f onclick={() => api.openScreenshots().catch(() => toast('Needs the Obsydyn app'))}><Icon name="folder" size={24} />Open the folder</button>
  </div>
  <div class="lead">Screenshots are saved as PNG files in Pictures/Obsydyn. During a game, press the Home button and choose Screenshot.</div>
  {#if !shots.list.length}<div class="lead">Nothing here yet.</div>{/if}
  <div class="gal">
    {#each shots.list as c (c.path)}
      <button class="cap plain" data-f onclick={() => open(c)}>
        {#if c.thumb}<img class="th" src={c.thumb} alt="" />{/if}
        <span class="cs"></span>
        <span class="ct">{c.title}<small>{when(c.ts)}</small></span>
      </button>
    {/each}
  </div>
</section>

{#if view}
  <div class="vw" data-ov>
    {#if full}<img class="img" src={full} alt="" />{/if}
    <div class="info glass"><b>{view.title}</b><span>{when(view.ts)}</span>
      <button class="btn sm danger" data-f data-default onclick={() => view && del(view)}>Delete</button>
      <button class="btn sm" data-f onclick={() => (view = null)}>Close</button></div>
  </div>
{/if}

<style>
  .gal { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; padding: 10px 6px; }
  .cap { position: relative; aspect-ratio: 16 / 10; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; }
  .cap:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 30px 70px rgba(0, 0, 0, 0.6); z-index: 3; }
  .cs { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), transparent 60%); }
  .ct { position: absolute; left: 18px; right: 18px; bottom: 14px; font-size: 1.25rem; font-weight: 700; display: flex; flex-direction: column; gap: 3px; } .ct small { font-size: 0.9rem; color: var(--dim); font-weight: 500; }
  .vw { position: absolute; inset: 0; z-index: 66; background: #05060a; }
  .img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .th { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .info { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); display: flex; align-items: center; gap: 18px; padding: 16px 26px; border-radius: 40px; font-size: 1.1875rem; }
  .info span { color: var(--dim); }
</style>
