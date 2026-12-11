<script lang="ts">
  // A new version is out: one card, once per version. Install now, or later (Settings, Updates).
  import Icon from './Icon.svelte'
  import { app, closeOv, installUpdate, notesHeads, updMode, setG } from './state.svelte'
  import { backHandlers } from './nav'
  const r = $derived(app.updRel)
  const heads = $derived(r ? notesHeads(r.notes) : [])
  const mb = $derived(r?.size ? Math.round(r.size / 1e6) + ' MB' : '')
  const auto = $derived({ ask: '', start: 'Otherwise it installs the next time Obsydyn starts.', play: 'Otherwise it downloads during a long game and installs when you close it.', both: 'Otherwise it installs at the next start, or after a long game.' }[updMode()] ?? '')
  function later() { app.updNote = false; closeOv('updnote') }
  function now() { app.updNote = false; closeOv('updnote'); installUpdate() }
  $effect(() => { backHandlers.updnote = later; return () => { delete backHandlers.updnote } })
</script>

<div class="un" data-ov>
  <div class="card glass">
    <div class="badge"><span class="ring"></span><Icon name="download" size={40} /></div>
    <div class="eyebrow">{r?.prerelease ? 'Beta update' : 'Update'}{mb ? ' · ' + mb : ''}</div>
    <div class="h2">Obsydyn {r?.version} is here</div>
    {#if heads.length}
      <ul>{#each heads as h}<li><Icon name="check" size={18} />{h}</li>{/each}</ul>
    {/if}
    <div class="acts">
      <button class="btn primary" data-f data-default onclick={now}><Icon name="download" size={24} />Install now</button>
      <button class="btn" data-f onclick={later}>Later</button>
    </div>
    <div class="muted small">Takes about a minute and keeps everything as it is. {auto}</div>
  </div>
</div>

<style>
  .un { position: absolute; inset: 0; z-index: 72; display: grid; place-items: center; background: rgba(4, 5, 9, 0.6); backdrop-filter: blur(18px); animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .card { width: 760px; border-radius: 40px; padding: 46px 52px 40px; display: flex; flex-direction: column; align-items: flex-start; gap: 14px; animation: up 0.5s var(--ease); }
  @keyframes up { from { transform: translateY(24px) scale(0.98); } }
  .badge { position: relative; width: 84px; height: 84px; border-radius: 26px; display: grid; place-items: center; background: linear-gradient(135deg, color-mix(in srgb, var(--ac) 70%, #fff 0%), color-mix(in srgb, var(--ac) 40%, #000)); margin-bottom: 10px; box-shadow: 0 18px 50px color-mix(in srgb, var(--ac) 40%, transparent); }
  .ring { position: absolute; inset: -8px; border-radius: 32px; border: 2px solid color-mix(in srgb, var(--ac) 60%, transparent); animation: pulse 2.4s ease-out infinite; }
  @keyframes pulse { from { opacity: 0.9; transform: scale(0.94); } to { opacity: 0; transform: scale(1.18); } }
  ul { list-style: none; margin: 6px 0 10px; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; width: 100%; }
  li { display: flex; align-items: center; gap: 10px; font-size: 1.125rem; font-weight: 600; color: var(--dim); }
  li :global(svg) { color: var(--ac); flex: none; }
  .acts { display: flex; gap: 14px; margin-top: 8px; }
  .small { font-size: 1rem; margin-top: 6px; }
</style>
