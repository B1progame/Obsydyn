<script lang="ts">
  import HintText from './HintText.svelte'
  // Streaming, web apps and web games, opened in Obsydyn's own browser: fullscreen, no browser frame,
  // a small bar at the top (move to the top edge, or press Start).
  import Icon from './Icon.svelte'
  import AddSite from './AddSite.svelte'
  import { MEDIA, GAME_SITES } from './catalog'
  import { LOGOS } from './logos'
  import type { Service } from './catalog'
  import { sites, openSite, removeSite, iconOf, type Site } from './web.svelte'
  import { gs } from './state.svelte'
  let adding = $state<null | Site['kind']>(null)
  const mine = $derived(sites())
  const games = $derived(mine.filter(s => s.kind === 'game'))
  const apps = $derived(mine.filter(s => s.kind === 'app'))
  let bad = $state<Record<string, boolean>>({})
</script>

<section class="pg scroll">
  <div class="sec">
    <div class="h2">Watch and listen</div>
    <div class="cards">
      {#each MEDIA as m}{@render card(m, () => openSite(m.url, m.name))}{/each}
      {#each apps as s (s.id)}{@render site(s)}{/each}
      <button class="card plain add" data-f onclick={() => (adding = 'app')}><span class="big"><Icon name="plus" size={40} /></span><span class="ct"><b>Add a website</b><small>Any web app or site</small></span></button>
    </div>
  </div>

  <div class="sec">
    <div class="h2">Web games</div>
    <div class="cards">
      {#each games as s (s.id)}{@render site(s)}{/each}
      {#each GAME_SITES as m}{@render card(m, () => openSite(m.url, m.name, 'game'))}{/each}
      <button class="card plain add" data-f onclick={() => (adding = 'game')}><span class="big"><Icon name="plus" size={40} /></span><span class="ct"><b>Add a web game</b><small>Its address, like a .io game</small></span></button>
    </div>
  </div>

  <div class="note muted">
    {#if gs('web_in', 'obsydyn') === 'system'}<span>Sites open in your usual browser (Settings, Network and devices).</span>{:else}<span><HintText text="Opens fullscreen in Obsydyn. Press [menu] for back, reload and close." /></span>{/if}
    <span><HintText text="Hold Esc or [view] to close a site. [y] removes a site you added." /></span>
  </div>
</section>

{#snippet card(m: Service, go: () => void)}
  <button class="card plain brand" data-f onclick={go} style="--g:linear-gradient(145deg,{m.bg[0]},{m.bg[1]})">
    <span class="logo">
      {#if m.logo}<svg viewBox="0 0 24 24" width="64" height="64" aria-hidden="true"><path d={LOGOS[m.logo]} fill={m.ink ?? '#fff'} /></svg>
      {:else if !bad[m.id]}<img src={iconOf(m.url)} alt="" referrerpolicy="no-referrer" onerror={() => (bad[m.id] = true)} />
      {:else}<Icon name={m.icon} size={52} />{/if}
    </span>
    <span class="ct"><b>{m.name}</b><small>{m.sub}</small></span>
  </button>
{/snippet}

{#snippet site(s: Site)}
  <button class="card plain mine" data-f onclick={() => openSite(s.url, s.name, s.kind === 'game' ? 'game' : 'media')} onoptions={() => removeSite(s.id)}>
    <span class="big fav">{#if !bad[s.id]}<img src={iconOf(s.url)} alt="" referrerpolicy="no-referrer" onerror={() => (bad[s.id] = true)} />{:else}<Icon name={s.kind === 'game' ? 'pad' : 'globe'} size={40} />{/if}</span>
    <span class="ct"><b>{s.name}</b><small>{new URL(s.url).hostname.replace(/^www\./, '')}</small></span>
  </button>
{/snippet}

{#if adding}<AddSite kind={adding} onclose={() => (adding = null)} />{/if}

<style>
  .cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 24px; padding: 8px 6px; }
  .card { position: relative; height: 230px; border-radius: 30px; overflow: hidden; text-align: left; isolation: isolate; border: 1px solid var(--line); background: var(--g, rgba(255, 255, 255, 0.06)); }
  /* a soft light from the top corner, so the flat colour reads as a surface */
  .card::after { content: ''; position: absolute; inset: 0; z-index: 0; background: radial-gradient(120% 90% at 0% 0%, rgba(255, 255, 255, 0.18), transparent 55%), linear-gradient(0deg, rgba(0, 0, 0, 0.35), transparent 60%); }
  .big { position: absolute; z-index: 1; left: 26px; top: 26px; width: 76px; height: 76px; border-radius: 22px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.16); }
  .ct { position: absolute; z-index: 1; left: 26px; right: 22px; bottom: 22px; display: flex; flex-direction: column; gap: 4px; font-size: 1.5rem; font-weight: 750; letter-spacing: -0.01em; }
  .ct b, .ct small { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .ct b { font: inherit; }
  .ct small { font-size: 1rem; font-weight: 550; color: rgba(255, 255, 255, 0.78); }
  .card:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 0 0 9px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.6); }
  .mine { background: rgba(255, 255, 255, 0.07); }
  .add { border: 2px dashed rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.03); }
  .add::after, .mine::after { display: none; }
  .add .big { background: rgba(255, 255, 255, 0.08); }
  .add:focus { background: rgba(255, 255, 255, 0.1); }
  /* a service's own mark, large and without a tile, like a console's media row */
  .logo { position: absolute; z-index: 1; left: 28px; top: 28px; width: 64px; height: 64px; display: grid; place-items: center; filter: drop-shadow(0 4px 14px rgba(0, 0, 0, 0.35)); }
  /* a site's own icon sits on a white app tile, so dark icons stay visible on any brand colour */
  .logo img { width: 64px; height: 64px; object-fit: contain; padding: 9px; border-radius: 18px; background: #fff; }
  .fav img { width: 48px; height: 48px; object-fit: contain; border-radius: 10px; }
  .note { font-size: 1.125rem; line-height: 1.5; margin: 8px 6px 0; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); display: flex; flex-direction: column; gap: 6px; max-width: 980px; }
  .card:focus-visible { outline: none; }
</style>
