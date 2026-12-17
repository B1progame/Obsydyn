<script lang="ts">
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import { app, playGame, playSecs, srcLabel, openGame, openOv } from './state.svelte'
  import { duration } from './i18n'
  const inst = $derived(app.games.filter(g => g.source.startsWith('minecraft')))
</script>

<section class="pg scroll">
  <div class="sec">
    <div class="h2">Instances</div>
    <div class="lead">Java and Bedrock, started directly. Each profile keeps its own worlds, settings and play time.</div>
    <div class="tiles">
      {#each inst as g (g.id)}
        <button class="tile2" data-f onclick={() => (openGame(g))} onoptions={() => playGame(g)}>
          <span class="ic" style="--g:linear-gradient(135deg,{g.palette[1]},{g.palette[2]}); position:relative; overflow:hidden">{#if g.img?.tile}<Art {g} />{:else}<Icon name="cube" size={34} />{/if}</span>
          <span class="tt">{g.title}<small>{srcLabel(g.source)} · {duration(playSecs(g))}</small></span>
        </button>
      {:else}
        <div class="lead">No Minecraft instances found yet. Install Prism Launcher or the Bedrock launcher, then press Find games.</div>
      {/each}
    </div>
  </div>
  <div class="bar"><button class="btn" data-f onclick={() => openOv('analyze')}><Icon name="check" size={24} />Check Minecraft launchers on this PC</button></div>
</section>
