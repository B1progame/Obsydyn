<script lang="ts">
  // A new version is out: one card, once per version. Install now, or later (Settings, Updates).
  import Icon from './Icon.svelte'
  import Logo from './Logo.svelte'
  import Sheet from './Sheet.svelte'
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

<Sheet eyebrow={r?.prerelease ? 'Beta update ready' : 'Update ready'} title="Obsydyn {niceVer(r?.version)}" foot="Keeps your games, profiles and settings as they are. {auto}" z={72}>
  {#snippet mark()}<Logo size={78} glow />{/snippet}
  <div class="facts">
    {#if r?.prerelease}<span><Icon name="bolt" size={18} />Beta</span>{/if}
    {#if mb}<span><Icon name="download" size={18} />{mb}</span>{/if}
    <span><Icon name="clock" size={18} />About a minute</span>
  </div>
  {#if heads.length}
    <div class="new">What's new</div>
    <ul>{#each heads as h}<li><i><Icon name="check" size={18} sw={2.4} /></i>{h}</li>{/each}</ul>
  {/if}
  {#snippet actions()}
    <button class="btn primary" data-f data-default onclick={now}><Icon name="download" size={24} />Install now</button>
    <button class="btn" data-f onclick={later}>Later</button>
  {/snippet}
</Sheet>

<style>
  .facts { display: flex; gap: 10px; flex-wrap: wrap; }
  .facts span { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px; border-radius: 20px; background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.09); color: var(--dim); font-weight: 620; font-size: 1rem; }
  .new { margin-top: 28px; font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: var(--faint); }
  ul { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 10px; }
  li { display: flex; align-items: center; gap: 16px; padding: 14px 18px; border-radius: 20px; background: rgba(255, 255, 255, 0.045); font-size: 1.1875rem; font-weight: 600; line-height: 1.3; }
  li i { width: 34px; height: 34px; flex: none; border-radius: 50%; display: grid; place-items: center; color: #0a0c14; background: linear-gradient(150deg, color-mix(in srgb, var(--ac) 55%, #fff), var(--ac)); }
</style>
