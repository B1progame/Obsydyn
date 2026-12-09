<script lang="ts">
  import Icon from './Icon.svelte'
  import { SYSTEMS } from './catalog'
  import { app, playGame, openOv, toast , openGame } from './state.svelte'
  const emu = $derived(app.games.filter(g => g.source === 'emulator'))
</script>

<section class="pg scroll">
  <div class="lead">Your own game files, started in the right emulator. Obsydyn never ships games or firmware.</div>
  {#if emu.length}
    <div class="sec"><div class="h2">Your games</div>
      <div class="tiles">{#each emu as g (g.id)}<button class="tile2" data-f onclick={() => (openGame(g))} onoptions={() => playGame(g)}><span class="ic" style="--g:linear-gradient(135deg,{g.palette[1]},{g.palette[2]})"><Icon name="chip" size={32} /></span><span class="tt">{g.title}<small>{g.sub}</small></span></button>{/each}</div></div>
  {/if}
  <div class="sec"><div class="h2">Systems</div>
    <div class="tiles">{#each SYSTEMS as s}<button class="tile2" data-f onclick={() => toast(`${s.name}: add the folder with your games under Find games, then it appears here. Emulator: ${s.sub}.`)}><span class="ic" style="--g:linear-gradient(135deg,{s.pal[1]},{s.pal[2]})"><Icon name="chip" size={32} /></span><span class="tt">{s.name}<small>{s.sub}</small></span></button>{/each}</div></div>
  <div class="bar"><button class="btn" data-f onclick={() => openOv('scan')}><Icon name="folder" size={24} />Add a game folder</button></div>
</section>
