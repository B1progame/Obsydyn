<script lang="ts">
  // A new version is out: one card, once per version. Install now, or later (Settings, Updates).
  import Icon from './Icon.svelte'
  import { app, closeOv, installUpdate, notesHeads, niceVer, updMode } from './state.svelte'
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
    <div class="top">
      <div class="badge"><Icon name="download" size={34} /></div>
      <div><div class="h2">Obsydyn {niceVer(r?.version)}</div><div class="muted">{r?.prerelease ? 'New beta version' : 'New version'}{mb ? ', ' + mb : ''}</div></div>
    </div>
    {#if heads.length}
      <ul>{#each heads as h}<li>{h}</li>{/each}</ul>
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
  .card { width: 720px; border-radius: 40px; padding: 44px 48px 38px; display: flex; flex-direction: column; align-items: stretch; animation: up 0.5s var(--ease); }
  @keyframes up { from { transform: translateY(24px) scale(0.98); } }
  .top { display: flex; align-items: center; gap: 24px; }
  .top .h2 { font-size: 2.125rem; line-height: 1.15; } .top .muted { font-size: 1.125rem; margin-top: 4px; }
  .badge { width: 76px; height: 76px; border-radius: 24px; display: grid; place-items: center; flex: none; color: #0a0c14; background: linear-gradient(150deg, color-mix(in srgb, var(--ac) 60%, #fff), var(--ac)); }
  ul { list-style: none; margin: 30px 0 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  li { position: relative; padding-left: 24px; font-size: 1.25rem; font-weight: 560; line-height: 1.35; }
  li::before { content: ''; position: absolute; left: 2px; top: 0.56em; width: 7px; height: 7px; border-radius: 50%; background: var(--ac); }
  .acts { display: flex; gap: 14px; margin-top: 34px; } .acts .btn { flex: 1; justify-content: center; }
  .small { font-size: 1.0625rem; line-height: 1.45; margin-top: 22px; }
</style>
