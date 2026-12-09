<script lang="ts">
  import Cards from './Cards.svelte'
  import { MODRINTH, type Card } from './catalog'
  import { app, toast } from './state.svelte'
  let tab = $state('Mods')
  const inst = $derived(app.games.filter(g => g.source.startsWith('minecraft_java'))[0])
  function pick(c: Card) { toast(app.offline ? 'Offline. Modrinth needs the internet.' : `${c.title} installs into ${inst?.title ?? 'your Minecraft instance'}. Added to the profile's list.`) }
</script>

<section class="pg scroll">
  <div class="lead">Mods, modpacks, shaders and resource packs from Modrinth. Installs go to the Minecraft instance you pick, and updates show up in Updates.</div>
  <div class="bar">{#each Object.keys(MODRINTH) as k}<button class="chip plain" class:on={tab === k} data-f onclick={() => (tab = k)}>{k}</button>{/each}</div>
  <Cards items={MODRINTH[tab]} onpick={pick} />
</section>
