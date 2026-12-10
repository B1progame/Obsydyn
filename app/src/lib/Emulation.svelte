<script lang="ts">
  import Icon from './Icon.svelte'
  import { SYSTEMS, PORTS } from './catalog'
  import { app, playGame, openOv, toast, openGame } from './state.svelte'
  const emu = $derived(app.games.filter(g => g.source === 'emulator'))
  const ports = $derived(app.games.filter(g => g.source === 'recomp'))
  const missing = $derived(PORTS.filter(p => !ports.some(g => g.title === p.name)))
  // a port's own picture when there is one; an image that fails to load falls back to the drawn wand
  let bad = $state<Record<string, boolean>>({})
  // the catalog of recomps and emulators that could be added: hidden until asked for
  let more = $state(false)
</script>

{#snippet thumb(src: string | undefined, pal: string[], icon: string)}
  <span class="ic" class:pic={src && !bad[src]} style="--g:linear-gradient(135deg,{pal[1]},{pal[2]})">
    {#if src && !bad[src]}<img src={src} alt="" draggable="false" onerror={() => (bad[src] = true)} />{:else}<Icon name={icon} size={32} />{/if}
  </span>
{/snippet}

<section class="pg scroll">
  <div class="lead">Console games on this PC two ways: emulators run your own game files, and recomps are console games rebuilt as real PC programs, with widescreen, high frame rates and mods. Obsydyn never ships games or firmware.</div>
  {#if ports.length}
    <div class="sec"><div class="h2">PC ports and recomps</div>
      <div class="tiles">{#each ports as g (g.id)}<button class="tile2" data-f onclick={() => openGame(g)} onoptions={() => playGame(g)}>{@render thumb(g.img?.tile, g.palette, 'wand')}<span class="tt">{g.title}<small>PC port, runs natively</small></span></button>{/each}</div></div>
  {/if}
  {#if emu.length}
    <div class="sec"><div class="h2">Your games</div>
      <div class="tiles">{#each emu as g (g.id)}<button class="tile2" data-f onclick={() => openGame(g)} onoptions={() => playGame(g)}><span class="ic" style="--g:linear-gradient(135deg,{g.palette[1]},{g.palette[2]})"><Icon name="chip" size={32} /></span><span class="tt">{g.title}<small>{g.sub}</small></span></button>{/each}</div></div>
  {/if}
  {#if !ports.length && !emu.length}
    <div class="empty glass"><Icon name="chip" size={40} /><div><div class="h3">Nothing installed yet</div><div class="muted">No recomps or emulator games were found on this PC. Add a folder, or see what you can get.</div></div></div>
  {/if}
  {#if more}
    <div class="sec"><div class="h2">Recomps you can get</div>
      <div class="tiles">{#each missing as p}<button class="tile2 soft" data-f onclick={() => toast(`${p.name}: ${p.need}. Install it, put it in your Games or Applications folder, and Obsydyn finds it on the next scan.`)}>{@render thumb(p.icon, p.pal, 'wand')}<span class="tt">{p.name}<small>Not installed · {p.sys}</small></span></button>{/each}</div></div>
    <div class="sec"><div class="h2">Emulators you can use</div>
      <div class="tiles">{#each SYSTEMS as s}<button class="tile2 soft" data-f onclick={() => toast(`${s.name}: install ${s.sub}, then add the folder with your own game files under Add a game folder.`)}><span class="ic" style="--g:linear-gradient(135deg,{s.pal[1]},{s.pal[2]})"><Icon name="chip" size={32} /></span><span class="tt">{s.name}<small>Not set up · {s.sub}</small></span></button>{/each}</div></div>
  {/if}
  <div class="bar">
    <button class="btn" data-f onclick={() => openOv('scan')}><Icon name="folder" size={24} />Add a game folder</button>
    <button class="btn" data-f onclick={() => (more = !more)}><Icon name={more ? 'x' : 'plus'} size={24} />{more ? 'Hide what you can get' : 'Find more recomps and emulators'}</button>
    <button class="btn" data-f onclick={() => openOv('analyze')}><Icon name="shield" size={24} />Check this PC</button>
  </div>
</section>

<style>
  .soft { opacity: 0.72; }
  .empty { display: flex; gap: 22px; align-items: center; padding: 28px 32px; border-radius: 30px; max-width: 1100px; }
  .empty .h3 { font-size: 1.375rem; font-weight: 700; margin-bottom: 4px; }
  .ic.pic { overflow: hidden; background: rgba(0, 0, 0, 0.35); }
  .ic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .soft:focus-visible, .soft:hover { opacity: 1; }
</style>
