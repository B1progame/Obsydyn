<script lang="ts">
  import Icon from './Icon.svelte'
  import { MEDIA } from './catalog'
  import { toast, app } from './state.svelte'
  function open(m: (typeof MEDIA)[number]) {
    if (m.kind === 'web') toast(app.offline ? 'Offline. This web app needs the internet.' : `${m.name} opens as a web app in its own window.`)
    else toast(`${m.name} starts if installed. Otherwise use the install button.`)
  }
</script>

<section class="pg scroll">
  <div class="lead">Streaming and media. Each tile says whether it is a native app or a web app, and native ones have a curated installer.</div>
  <div class="tiles">
    {#each MEDIA as m}
      <button class="tile2" data-f onclick={() => open(m)} onoptions={() => m.installer && toast(`${m.installer}: handed to the system installer.`)}>
        <span class="ic" style="--g:linear-gradient(135deg,{m.pal[1]},{m.pal[2]})"><Icon name={m.icon} size={34} /></span>
        <span class="tt">{m.name}<small>{m.sub}</small><span class="pill">{m.kind === 'native' ? 'Native app' : 'Web app'}</span></span>
      </button>
    {/each}
  </div>
  <div class="lead">Press O on a native tile to install it.</div>
</section>
