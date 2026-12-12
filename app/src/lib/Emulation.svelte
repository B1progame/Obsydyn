<script lang="ts">
  // Console games on this PC: a big hero for the one played last, then shelves of covers like the
  // Library (PC ports first, then each console's emulated games), each row ending in a "+" card.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import { SYSTEMS, PORTS } from './catalog'
  import { app, playGame, openOv, toast, openGame } from './state.svelte'
  import type { Game } from './types'
  const emu = $derived(app.games.filter(g => g.source === 'emulator'))
  const ports = $derived(app.games.filter(g => g.source === 'recomp'))
  const missing = $derived(PORTS.filter(p => !ports.some(g => g.title === p.name)))
  // last played first: the hero is the console game you were playing
  const rank = (g: Game) => { const i = app.recent.indexOf(g.id); return i < 0 ? 1e6 : i }
  const hero = $derived([...ports, ...emu].sort((a, b) => rank(a) - rank(b))[0])
  // emulated games per console ("Nintendo 64 · RetroArch" -> Nintendo 64)
  const shelves = $derived(Object.entries(emu.reduce<Record<string, Game[]>>((m, g) => { const k = (g.sub || 'Other').split(' · ')[0]; (m[k] ??= []).push(g); return m }, {})))
  let bad = $state<Record<string, boolean>>({})
  // the catalog of recomps and emulators that could be added: hidden until asked for
  let more = $state(false)
</script>

{#snippet cover(g: Game, sub: string)}
  <button class="cover plain" data-f onclick={() => openGame(g)} onoptions={() => playGame(g)}>
    <Art {g} pos="60% 50%" />
    <span class="cs"></span>
    <span class="ct"><b>{g.title}</b><small>{sub}</small></span>
  </button>
{/snippet}

{#snippet addCard(label: string, sub: string)}
  <button class="cover plain add" data-f onclick={() => (more = !more)}>
    <span class="plus"><Icon name={more ? 'x' : 'plus'} size={34} /></span>
    <span class="ct"><b>{more ? 'Hide the catalog' : label}</b><small>{sub}</small></span>
  </button>
{/snippet}

{#snippet pick(src: string | undefined, pal: string[], icon: string)}
  <span class="ic" class:pic={src && !bad[src]} style="--g:linear-gradient(135deg,{pal[1]},{pal[2]})">
    {#if src && !bad[src]}<img src={src} alt="" draggable="false" onerror={() => (bad[src] = true)} />{:else}<Icon name={icon} size={30} />{/if}
  </span>
{/snippet}

<section class="pg scroll">
  {#if hero}
    <div class="hero">
      <Art g={hero} pos="60% 40%" full />
      <span class="scrim"></span>
      <div class="hi">
        <span class="kick">{hero.source === 'recomp' ? 'PC port · runs natively' : (hero.sub || 'Emulated')}</span>
        <div class="ht">{hero.title}</div>
        <div class="hb">
          <button class="btn primary" data-f onclick={() => playGame(hero)}><Icon name="play" size={26} />Play</button>
          <button class="btn" data-f onclick={() => openGame(hero)}>Game page</button>
        </div>
      </div>
    </div>
  {:else}
    <div class="empty glass"><Icon name="chip" size={40} /><div><div class="h3">No console games yet</div><div class="muted">Recomps are console games rebuilt as real PC programs. Emulators play your own game files. Obsydyn never ships games or firmware.</div></div></div>
  {/if}

  {#if ports.length}
    <div class="sec"><div class="h2">PC ports and recomps</div>
      <div class="grid">
        {#each ports as g (g.id)}{@render cover(g, 'Runs natively')}{/each}
        {@render addCard('Find more', 'Recomps and emulators')}
      </div></div>
  {/if}
  {#each shelves as [sys, games] (sys)}
    <div class="sec"><div class="h2">{sys}</div>
      <div class="grid">{#each games as g (g.id)}{@render cover(g, 'Emulated')}{/each}</div></div>
  {/each}
  {#if !ports.length}<div class="grid">{@render addCard('Find recomps', 'And emulators you can use')}</div>{/if}

  {#if more}
    <div class="sec"><div class="h2">Recomps you can get</div>
      <div class="tiles">{#each missing as p}<button class="tile2 soft" data-f onclick={() => toast(`${p.name}: ${p.need}. Install it, put it in your Games or Applications folder, and Obsydyn finds it on the next scan.`)}>{@render pick(p.icon, p.pal, 'wand')}<span class="tt">{p.name}<small>{p.sys}</small></span></button>{/each}</div></div>
    <div class="sec"><div class="h2">Emulators you can use</div>
      <div class="tiles">{#each SYSTEMS as s}<button class="tile2 soft" data-f onclick={() => toast(`${s.name}: install ${s.sub}, then add the folder with your own game files under Add a game folder.`)}><span class="ic" style="--g:linear-gradient(135deg,{s.pal[1]},{s.pal[2]})"><Icon name="chip" size={30} /></span><span class="tt">{s.name}<small>{s.sub}</small></span></button>{/each}</div></div>
  {/if}

  <div class="foot">
    <button class="btn sm" data-f onclick={() => openOv('scan')}><Icon name="folder" size={22} />Add a game folder</button>
    <button class="btn sm" data-f onclick={() => openOv('analyze')}><Icon name="shield" size={22} />Check this PC</button>
    <span class="muted note">Your own game files only. Obsydyn never ships games or firmware.</span>
  </div>
</section>

<style>
  .hero { position: relative; flex: none; height: 400px; border-radius: 34px; overflow: hidden; border: 1px solid var(--line); isolation: isolate; }
  .scrim { position: absolute; inset: 0; z-index: 1; background: linear-gradient(90deg, rgba(4, 5, 9, 0.9) 0%, rgba(4, 5, 9, 0.62) 38%, rgba(4, 5, 9, 0) 70%), linear-gradient(0deg, rgba(4, 5, 9, 0.55), transparent 50%); }
  .hi { position: absolute; z-index: 2; left: 56px; bottom: 48px; display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
  .kick { font-size: 1rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255, 255, 255, 0.7); }
  .ht { font-size: 3.5rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.02; text-shadow: 0 2px 24px rgba(0, 0, 0, 0.5); }
  .hb { display: flex; gap: 14px; margin-top: 10px; }
  .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 24px; padding: 8px 6px; }
  .cover { position: relative; aspect-ratio: 3/4; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; isolation: isolate; }
  .cs { position: absolute; inset: 0; z-index: 1; border-radius: inherit; background: linear-gradient(0deg, rgba(4, 5, 9, 0.94) 0%, rgba(4, 5, 9, 0.72) 24%, rgba(4, 5, 9, 0.2) 46%, rgba(4, 5, 9, 0) 60%); }
  .ct { position: absolute; z-index: 2; left: 20px; right: 20px; bottom: 18px; font-size: 1.375rem; font-weight: 700; line-height: 1.15; display: flex; flex-direction: column; gap: 6px; text-shadow: 0 1px 12px rgba(0, 0, 0, 0.7); }
  .ct b { font: inherit; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .ct small { font-size: 0.9375rem; font-weight: 550; color: rgba(255, 255, 255, 0.72); }
  .cover:focus { transform: scale(1.06); box-shadow: 0 0 0 4px #fff, 0 0 0 9px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.6); }
  .add { border: 2px dashed rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.03); }
  .add .plus { position: absolute; left: 50%; top: 40%; translate: -50% -50%; width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.08); }
  .add .ct { text-shadow: none; }
  .add:focus { background: rgba(255, 255, 255, 0.1); }
  .soft { opacity: 0.8; }
  .soft:focus-visible, .soft:hover { opacity: 1; }
  .empty { display: flex; gap: 22px; align-items: center; padding: 28px 32px; border-radius: 30px; max-width: 1100px; }
  .empty .h3 { font-size: 1.375rem; font-weight: 700; margin-bottom: 4px; }
  .ic.pic { overflow: hidden; background: rgba(0, 0, 0, 0.35); }
  .ic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .foot { display: flex; gap: 12px; align-items: center; margin: 4px 6px 0; }
  .note { margin-left: 12px; font-size: 1rem; }
</style>
