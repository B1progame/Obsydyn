<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, topRow, byId, playSecs, lastPlayedText, playGame, profile, openOv, srcLabel, setG, rescan, toast, loadGames } from './state.svelte'
  import { t, duration } from './i18n'
  import { greeting } from './util'
  import { focusFirst } from './nav'
  import { fade, fly } from 'svelte/transition'
  import { hash } from './util'

  const row = $derived(topRow())
  const sel = $derived(byId(app.sel))
  const recent = $derived(byId(app.recent[0] ?? '') ?? row[0])
  const ach = $derived.by(() => { const s = sel?.seed ?? 7; const u = 4 + (s % 28); return { u, n: u + 8 + (s % 19) } })
  const week = $derived.by(() => { const h = hash(sel?.id ?? 'home'); return Array.from({ length: 7 }, (_, i) => 18 + ((h >> (i * 3)) % 70)) })
  let busy = $state(false)

  async function demo() { await setG('demo', 'true'); await loadGames([]); app.sel = app.games[0]?.id ?? ''; setTimeout(() => focusFirst(), 80) }
  async function find() { busy = true; const n = await rescan(); busy = false; toast(n ? `Found ${n} games` : 'No games found yet. Add a folder in Settings, Library.') }
  function open(id: string) { app.detailFor = byId(id) ?? null }
</script>

<section class="home">
  {#if row.length === 0}
    <div class="empty">
      <div class="gem"><Icon name="gem" size={64} sw={1.2} /></div>
      <h1 class="h1">{t('empty.title')}</h1>
      <p class="muted">{t('empty.text')}</p>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={find}>{busy ? t('loadingGames') + '…' : t('scan')}</button>
        <button class="btn" data-f onclick={demo}>{t('demo')}</button>
      </div>
    </div>
  {:else}
    {#key sel?.id ?? 'home'}
      <div class="backdrop" in:fade={{ duration: 900 }} out:fade={{ duration: 900 }}>{#if sel}<div class="drift"><Art g={sel} pos="60% 45%" full /></div>{/if}</div>
    {/key}
    <div class="shade"></div>

    <div class="tiles enter-tiles">
      <button class="tile home plain" class:sel={!sel} data-entry={!sel ? "" : undefined} data-f data-default onfocus={() => (app.sel = '')} onclick={() => (app.sel = '')} aria-label="Home"><Icon name="gem" size={46} sw={1.3} /></button>
      <button class="tile apps plain" data-f onclick={() => openOv('apps')} aria-label="Apps"><Icon name="library" size={40} sw={1.4} /></button>
      {#each row as g (g.id)}
        <button class="tile plain" class:sel={sel?.id === g.id} data-entry={sel?.id === g.id ? "" : undefined} data-f onfocus={() => (app.sel = g.id)} onclick={() => open(g.id)}>
          <Art {g} />
          {#if g.coop}<i class="badge"><Icon name="users" size={18} /></i>{/if}
          {#if sel?.id === g.id}<span class="name">{g.title}</span>{/if}
        </button>
      {/each}
    </div>

    <div class="hero enter-hero">
      {#key sel?.id ?? 'home'}
      <div class="heroin" in:fly={{ y: 22, duration: 650, delay: 120 }}>
      {#if sel}
        <div class="eyebrow">{sel.sub}</div>
        <h1 class="h1 title">{sel.title}</h1>
        <div class="acts">
          <button class="btn primary" data-f data-entry onclick={() => playGame(sel)}><Icon name="play" size={26} />{app.running.some(r => r.game === sel.id) ? t('resume') : (playSecs(sel) > 0 ? t('resume') : t('play'))}</button>
          <button class="btn round" data-f onclick={() => open(sel.id)} aria-label={t('options')}><Icon name="dots" size={30} /></button>
          <div class="facts">
            <span><b>{duration(playSecs(sel))}</b>{t('played')}</span>
            <span><b>{lastPlayedText(sel) || t('never')}</b>{t('lastplayed')}</span>
            {#if sel.coop}<span><b>{sel.guestFriendly ? 'Guests welcome' : 'Needs an account'}</b>Split screen</span>{/if}
          </div>
        </div>
      {:else}
        <div class="eyebrow">{greeting(new Date(), app.lang)}</div>
        <h1 class="h1 title">{profile()?.name}</h1>
        {#if recent}
          <div class="acts"><button class="btn primary" data-f onclick={() => playGame(recent)}><Icon name="play" size={26} />{t('continue')}: {recent.title}</button></div>
        {/if}
      {/if}
      </div>
      {/key}
    </div>

    <div class="cards">
      <button class="card glass plain enter-card" data-f onclick={() => (app.detailFor = sel ?? recent ?? null)}>
        <span class="eyebrow">{t('stats')}</span>
        <span class="big">{ach.u}<small> / {ach.n}</small></span>
        <span class="bar"><i style:width="{(ach.u / ach.n) * 100}%"></i></span>
        <span class="week">{#each week as h}<i style:height="{h}%"></i>{/each}</span>
      </button>
      <button class="card glass plain enter-card" data-f onclick={() => (app.tab = 'modrinth')}>
        <span class="eyebrow">{t('news')}</span>
        <span class="head">{sel?.news ?? 'Minecraft Java 1.21.4 is out. 6 of your modpacks are compatible.'}</span>
        <span class="muted small">Modrinth, 3 hours ago</span>
      </button>
      <button class="card glass plain enter-card" data-f onclick={() => openOv('control')}>
        <span class="eyebrow">{t('status').split(' and ')[0]}</span>
        <span class="head">Better Adventures update</span>
        <span class="bar"><i style:width="{app.dl}%"></i></span>
        <span class="muted small">{Math.round(app.dl)} percent, 12 mod updates ready</span>
      </button>
      <button class="card glass plain enter-card" data-f onclick={() => openOv('settings')}>
        <span class="eyebrow">System</span>
        <span class="head">412 GB free of 1 TB</span>
        <span class="muted small">Controller 82 percent  ·  Network connected</span>
        <span class="pill">Obsydyn 0.2 is ready</span>
      </button>
    </div>
  {/if}
</section>

<style>
  .home { position: absolute; inset: 0; }
  .backdrop { position: absolute; inset: 0; overflow: hidden; }
  .drift { position: absolute; inset: -3%; animation: drift 38s ease-in-out infinite alternate; }
  @keyframes drift { from { transform: scale(1.02) translate(0, 0); } to { transform: scale(1.1) translate(-1.2%, 0.8%); } }
  .heroin { display: flex; flex-direction: column; gap: 20px; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5, 6, 10, 0.74) 0%, rgba(5, 6, 10, 0.3) 42%, rgba(5, 6, 10, 0) 68%), linear-gradient(0deg, rgba(5, 6, 10, 0.96) 0%, rgba(5, 6, 10, 0.55) 24%, rgba(5, 6, 10, 0) 52%), linear-gradient(180deg, rgba(5, 6, 10, 0.5) 0%, rgba(5, 6, 10, 0) 24%); }

  .tiles { position: absolute; left: 96px; top: 140px; display: flex; align-items: flex-end; gap: 16px; height: 232px; z-index: 5; max-width: 1800px; }
  .tile { position: relative; width: 112px; height: 112px; border-radius: 26px; overflow: hidden; flex: none; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line); transition: width 0.45s var(--ease), height 0.45s var(--ease), box-shadow 0.3s, transform 0.3s; display: grid; place-items: center; color: var(--ink); }
  .tile.sel, .tile:focus { width: 184px; height: 184px; border-radius: 40px; box-shadow: 0 0 0 4px #fff, 0 0 0 10px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.55), 0 0 90px color-mix(in srgb, var(--ac) 40%, transparent); z-index: 6; }
  .tiles:has(.tile:focus) .tile.sel:not(:focus) { box-shadow: none; }
  .tile.home { background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.05)); backdrop-filter: blur(20px); }
  .name { position: absolute; left: 0; right: 0; bottom: 0; padding: 36px 12px 12px; text-align: center; font-size: 1.0625rem; font-weight: 650; background: linear-gradient(0deg, rgba(0, 0, 0, 0.7), transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .badge { position: absolute; top: 10px; right: 10px; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: rgba(0, 0, 0, 0.5); backdrop-filter: blur(10px); }

  .hero { position: absolute; left: 96px; top: 410px; width: 1100px; z-index: 5; display: flex; flex-direction: column; gap: 20px; }
  .title { font-size: 6.4rem; font-weight: 800; letter-spacing: -0.04em; line-height: 0.96; max-width: 1200px; text-wrap: balance; text-shadow: 0 6px 40px rgba(0, 0, 0, 0.5); }
  .acts { display: flex; align-items: center; gap: 16px; margin-top: 8px; }
  .facts { display: flex; gap: 40px; margin-left: 26px; }
  .facts span { display: flex; flex-direction: column; gap: 4px; font-size: 0.9375rem; color: var(--faint); font-weight: 550; }
  .facts b { font-size: 1.3125rem; color: var(--ink); font-weight: 650; }

  .cards { position: absolute; left: 96px; right: 96px; bottom: 64px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 24px; z-index: 5; }
  .card { height: 200px; border-radius: 28px; padding: 26px 30px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; text-align: left; overflow: hidden; }
  .card:focus { transform: translateY(-6px) scale(1.015); box-shadow: 0 0 0 3px #fff, 0 0 0 8px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.5); }
  .big { font-size: 3rem; font-weight: 760; letter-spacing: -0.03em; line-height: 1; }
  .big small { font-size: 1.4rem; color: var(--faint); font-weight: 600; }
  .head { font-size: 1.4375rem; font-weight: 650; line-height: 1.25; letter-spacing: -0.01em; }
  .small { font-size: 1rem; }
  .bar { width: 100%; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); overflow: hidden; margin-top: auto; }
  .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); border-radius: 4px; transition: width 1s linear; }
  .week { display: flex; align-items: flex-end; gap: 6px; height: 30px; width: 100%; }
  .week i { flex: 1; background: rgba(255, 255, 255, 0.22); border-radius: 3px; }
  .pill { margin-top: auto; font-size: 0.9375rem; font-weight: 650; padding: 8px 16px; border-radius: 16px; background: color-mix(in srgb, var(--ac) 28%, transparent); }

  .empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; text-align: center; }
  .empty .gem { width: 132px; height: 132px; border-radius: 40px; display: grid; place-items: center; background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); border: 1px solid var(--line); margin-bottom: 14px; }
  .empty p { font-size: 1.375rem; max-width: 640px; }
  .empty .acts { margin-top: 18px; }
</style>
