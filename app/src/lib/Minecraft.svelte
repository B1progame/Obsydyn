<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, playGame, playSecs, toast, srcLabel , openGame } from './state.svelte'
  import { duration } from './i18n'
  const inst = $derived(app.games.filter(g => g.source.startsWith('minecraft')))
  const worlds = [['Survival, day 214', 'Today', 'forest'], ['Creative builds', 'Last week', 'blocks'], ['Hardcore', '2 months ago', 'dunes'], ['Skyblock', '3 months ago', 'ocean']] as const
  const tools = [['Prism Launcher', 'Runs Java instances and Modrinth packs', 'Installed'], ['Lunar Client', 'Optional, for the Lunar profile', 'Not installed'], ['mcpelauncher', 'Runs Bedrock on Linux', 'Not installed']]
  const pal: [string, string, string, string] = ['#0a0f06', '#35511a', '#a3e635', '#fef9c3']
</script>

<section class="pg scroll">
  <div class="sec">
    <div class="h2">Instances</div>
    <div class="lead">Java and Bedrock, started directly. Each profile keeps its own worlds, settings and play time.</div>
    <div class="tiles">
      {#each inst as g (g.id)}
        <button class="tile2" data-f onclick={() => (openGame(g))} onoptions={() => playGame(g)}>
          <span class="ic" style="--g:linear-gradient(135deg,{g.palette[1]},{g.palette[2]})"><Icon name="cube" size={34} /></span>
          <span class="tt">{g.title}<small>{srcLabel(g.source)} · {duration(playSecs(g))}</small></span>
        </button>
      {:else}
        <div class="lead">No Minecraft instances found yet. Install Prism Launcher or the Bedrock launcher, then press Find games.</div>
      {/each}
    </div>
  </div>
  <div class="sec">
    <div class="h2">Worlds</div>
    <div class="tiles">
      {#each worlds as w}
        <button class="tile2" data-f onclick={() => toast(`${w[0]} opens with the running instance.`)}>
          <span class="ic" style="overflow:hidden;position:relative"><Art scene={w[2]} {pal} seed={w[0].length} /></span>
          <span class="tt">{w[0]}<small>{w[1]}</small></span>
        </button>
      {/each}
    </div>
  </div>
  <div class="sec">
    <div class="h2">Launchers</div>
    <div class="tiles">
      {#each tools as x}
        <button class="tile2" data-f onclick={() => toast(x[2] === 'Installed' ? `${x[0]} is ready.` : `${x[0]} installs from its own site, then Obsydyn finds it.`)}>
          <span class="ic"><Icon name="box" size={32} /></span><span class="tt">{x[0]}<small>{x[1]}</small><span class="pill">{x[2]}</span></span>
        </button>
      {/each}
    </div>
  </div>
</section>
