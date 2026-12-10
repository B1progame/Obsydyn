<script lang="ts">
  import Icon from './Icon.svelte'
  import { MEDIA } from './catalog'
  import { toast, app } from './state.svelte'
  import { api } from './api'
  function open(m: (typeof MEDIA)[number]) {
    if (app.offline) { toast('Offline. This needs the internet.'); return }
    api.openUrl(m.url).then(() => toast(`${m.name} opens in your browser`)).catch(e => toast(String(e)))
  }
</script>

<section class="pg scroll">
  <div class="lead">Streaming and media, opened in your browser. Media apps you install, like Spotify or VLC, show up in your library after Find games.</div>
  <div class="tiles">
    {#each MEDIA as m}
      <button class="tile2" data-f onclick={() => open(m)}>
        <span class="ic" style="--g:linear-gradient(135deg,{m.pal[1]},{m.pal[2]})"><Icon name={m.icon} size={34} /></span>
        <span class="tt">{m.name}<small>{m.sub}</small></span>
      </button>
    {/each}
  </div>
</section>
