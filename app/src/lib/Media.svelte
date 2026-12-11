<script lang="ts">
  // Streaming, web apps and web games, opened in Obsydyn's own browser: fullscreen, no browser frame,
  // a small bar at the top (move to the top edge, or press Start).
  import Icon from './Icon.svelte'
  import AddSite from './AddSite.svelte'
  import { MEDIA, GAME_SITES } from './catalog'
  import { sites, openSite, removeSite, iconOf, type Site } from './web.svelte'
  import { gs } from './state.svelte'
  let adding = $state<null | Site['kind']>(null)
  const mine = $derived(sites())
  const games = $derived(mine.filter(s => s.kind === 'game'))
  const apps = $derived(mine.filter(s => s.kind === 'app'))
  let bad = $state<Record<string, boolean>>({})
</script>

<section class="pg scroll">
  <div class="lead">Opens in Obsydyn's own browser: fullscreen, nothing around it. Move to the top edge or press Start for back, reload and close. {gs('web_in', 'obsydyn') === 'system' ? 'Right now sites open in your usual browser (Settings, Network and devices).' : ''}</div>

  <div class="sec">
    <div class="h2">Watch and listen</div>
    <div class="tiles">
      {#each MEDIA as m}
        <button class="tile2" data-f onclick={() => openSite(m.url, m.name)}>
          <span class="ic" style="--g:linear-gradient(135deg,{m.pal[1]},{m.pal[2]})"><Icon name={m.icon} size={34} /></span>
          <span class="tt">{m.name}<small>{m.sub}</small></span>
        </button>
      {/each}
      {#each apps as s (s.id)}{@render site(s)}{/each}
      <button class="tile2 add" data-f onclick={() => (adding = 'app')}><span class="ic"><Icon name="plus" size={30} /></span><span class="tt">Add a website<small>Any web app or site</small></span></button>
    </div>
  </div>

  <div class="sec">
    <div class="h2">Web games</div>
    <div class="tiles">
      {#each games as s (s.id)}{@render site(s)}{/each}
      {#each GAME_SITES as m}
        <button class="tile2" data-f onclick={() => openSite(m.url, m.name, 'game')}>
          <span class="ic" style="--g:linear-gradient(135deg,{m.pal[1]},{m.pal[2]})"><Icon name={m.icon} size={34} /></span>
          <span class="tt">{m.name}<small>{m.sub}</small></span>
        </button>
      {/each}
      <button class="tile2 add" data-f onclick={() => (adding = 'game')}><span class="ic"><Icon name="plus" size={30} /></span><span class="tt">Add a web game<small>Its address, for example a .io game</small></span></button>
    </div>
    <div class="lead small">In a web game the controller belongs to the game: hold View for a second to close it. Y on a site you added removes it.</div>
  </div>
</section>

{#snippet site(s: Site)}
  <button class="tile2" data-f onclick={() => openSite(s.url, s.name, s.kind === 'game' ? 'game' : 'media')} onoptions={() => removeSite(s.id)}>
    <span class="ic fav">{#if !bad[s.id]}<img src={iconOf(s.url)} alt="" referrerpolicy="no-referrer" onerror={() => (bad[s.id] = true)} />{:else}<Icon name={s.kind === 'game' ? 'pad' : 'globe'} size={32} />{/if}</span>
    <span class="tt">{s.name}<small>{new URL(s.url).hostname.replace(/^www\./, '')}</small></span>
  </button>
{/snippet}

{#if adding}<AddSite kind={adding} onclose={() => (adding = null)} />{/if}

<style>
  .add .ic { background: rgba(255, 255, 255, 0.08); border: 1px dashed var(--line); }
  .fav img { width: 40px; height: 40px; object-fit: contain; border-radius: 8px; }
  .small { font-size: 1.0625rem; }
</style>
