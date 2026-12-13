<script lang="ts">
  import { locale } from './lang.svelte'
  // The trophy room: your trophy level and every game's achievements, graded into platinum, gold,
  // silver and bronze by how rare they are.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import Cup from './Cup.svelte'
  import TrophyArt from './TrophyArt.svelte'
  import { app, byId, closeOv, toast, profile } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tro, loadTrophies, counts, level, TIERS, TIER_NAME, tierOf, rarityOf, done, full, lastEarned, titleOf, imagesOf, OWN_ART, mcFrame } from './trophies.svelte'
  // pictures that failed to load (offline, a moved file): the drawn trophy stands in
  const bad: Record<string, boolean> = $state({})
  // the first of a game's pictures that has not failed
  const gimg = (g: GameTrophies, tall = false) => imagesOf(g, tall).find(u => !bad[u])
  type Pic = { earned: number | null; icon: string; icon_gray: string }
  // the picture of a trophy: the colour one once earned, the grey one before (the colour one, dimmed, when a service has no grey one)
  const pic = (t: Pic) => (t.earned !== null ? t.icon : t.icon_gray || t.icon)
  const dimmed = (t: Pic) => t.earned === null && (!t.icon_gray || t.icon_gray === t.icon)
  import type { GameTrophies } from './api'

  let filter = $state<'all' | 'got' | 'not'>('all')
  const games = $derived([...(tro.list ?? [])].sort((a, b) => lastEarned(b) - lastEarned(a) || done(b) / b.list.length - done(a) / a.list.length))
  const c = $derived(counts(tro.list))
  const lv = $derived(level(c))
  const total = $derived((tro.list ?? []).reduce((n, g) => n + g.list.length, 0))
  const earned = $derived((tro.list ?? []).reduce((n, g) => n + done(g), 0))
  const cur = $derived(tro.open ? (tro.list ?? []).find(g => g.game === tro.open) ?? null : null)
  const shown = $derived(cur ? [...cur.list].sort((a, b) => (b.earned ?? -1) - (a.earned ?? -1)).filter(t => filter === 'all' || (filter === 'got') === (t.earned !== null)) : [])
  const pct = (g: GameTrophies) => (g.list.length ? Math.round((done(g) / g.list.length) * 100) : 0)
  const gameCounts = (g: GameTrophies) => counts([g])
  const date = (s: number) => s ? new Date(s * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : 'Earned'

  $effect(() => { app.games.length; loadTrophies() })
  function openGame(g: GameTrophies) { tro.open = g.game; filter = 'all'; setTimeout(() => focusFirst('.tr .side [data-f]'), 60) }
  function back() { if (tro.open) { const id = tro.open; tro.open = ''; setTimeout(() => (document.querySelector(`.tr [data-game="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus(), 60) } else closeOv('trophies') }
  $effect(() => { backHandlers.trophies = back; return () => { delete backHandlers.trophies } })
  $effect(() => { if (tro.list) setTimeout(() => focusFirst(tro.open ? '.tr .side [data-f]' : '.tr .games [data-f]'), 80) })
</script>

<div class="tr" data-ov>
  <header>
    <button class="btn round" data-f onclick={back} aria-label="Back"><Icon name="left" size={26} /></button>
    <div class="ttl">
      <span class="eyebrow">{cur ? 'Trophies' : profile()?.name ?? ''}</span>
      <div class="h1">{cur ? titleOf(cur) : 'Trophies'}</div>
    </div>
    <div class="lvl glass">
      <svg viewBox="0 0 64 64" class="ring"><circle cx="32" cy="32" r="27" class="bg" /><circle cx="32" cy="32" r="27" class="fg" stroke-dasharray="{lv.pct * 169.6} 169.6" /></svg>
      <div class="lvn"><small>Level</small><b>{lv.lv}</b></div>
      <div class="tiers">
        {#each TIERS as t}<span class="tc"><Cup tier={t} size={30} /><b>{c[t]}</b></span>{/each}
      </div>
    </div>
  </header>

  {#if !tro.list}
    <div class="empty"><span class="spin"></span>Reading your achievements…</div>
  {:else if !tro.list.length}
    <div class="empty glass card">
      <Cup tier="gold" size={64} dim />
      <div class="h3">No trophies yet</div>
      <div class="muted">Achievements of Steam games you play on this PC show up here. Play a game with achievements, then come back.</div>
    </div>
  {:else if !cur}
    <div class="sum">
      <div class="st"><b>{earned}</b><span>trophies earned</span></div>
      <div class="st"><b>{total ? Math.round((earned / total) * 100) : 0}%</b><span>of all {total}</span></div>
      <div class="st"><b>{tro.list.length}</b><span>games with trophies</span></div>
      <div class="st"><b>{c.platinum}</b><span>completed to 100%</span></div>
    </div>
    <div class="games scroll">
      {#each games as g (g.game)}
        {@const gc = gameCounts(g)}
        {@const x = byId(g.game)}
        <button class="row glass plain" data-f data-game={g.game} onclick={() => openGame(g)}>
          <span class="cov">{#if x}<Art g={x} />{:else if gimg(g)}{@const u = gimg(g) ?? ''}<img class="gi" src={u} alt="" loading="lazy" onerror={() => (bad[u] = true)} />{:else}<Cup tier="bronze" size={40} />{/if}</span>
          <span class="mid">
            <span class="nm">{titleOf(g)}</span>
            <span class="bar"><i style:width="{pct(g)}%"></i></span>
            <span class="sub"><b>{pct(g)}%</b> · {done(g)} of {g.list.length}{g.source === 'xbox' ? ' · Xbox' : g.source === 'retro' ? ' · RetroAchievements' : g.source === 'epic' ? ' · Epic Games' : g.source === 'gog' ? ' · GOG' : g.source === 'rpcs3' ? ' · PlayStation 3' : g.source === 'minecraft' ? ' · Minecraft' : g.source === 'obsydyn' ? ' · Obsydyn' : ''}</span>
          </span>
          <span class="mini">
            {#each TIERS as t}{#if t !== 'platinum' || full(g)}<span class="tc"><Cup tier={t} size={22} dim={!gc[t]} /><b>{gc[t]}</b></span>{/if}{/each}
          </span>
        </button>
      {/each}
    </div>
  {:else}
    {@const x = byId(cur.game)}
    {@const gc = gameCounts(cur)}
    <div class="detail">
      <aside class="side">
        <div class="big">{#if x}<Art g={x} />{:else if gimg(cur, true)}{@const u = gimg(cur, true) ?? ''}<img class="gi" src={u} alt="" onerror={() => (bad[u] = true)} />{:else}<span class="cup"><Cup tier="gold" size={120} dim /></span>{/if}{#if full(cur)}<span class="plat"><Cup tier="platinum" size={46} /></span>{/if}</div>
        <div class="prog"><b>{pct(cur)}%</b><span>{done(cur)} of {cur.list.length} earned</span></div>
        <span class="bar lg"><i style:width="{pct(cur)}%"></i></span>
        <div class="mini col">{#each TIERS.slice(1) as t}<span class="tc"><Cup tier={t} size={26} /><span>{TIER_NAME[t]}</span><b>{gc[t]}</b></span>{/each}</div>
        <div class="filters">
          {#each [['all', 'All'], ['got', 'Earned'], ['not', 'Not earned']] as [k, l]}<button class="chip plain" class:on={filter === k} data-f onclick={() => (filter = k as typeof filter)}>{l}</button>{/each}
        </div>
        {#if !tro.rarity[cur.game] && !cur.list.some(t => t.tier)}<div class="hint">{app.offline ? 'Offline: trophy grades need the internet once.' : 'Grades follow how rare each one is among Steam players.'}</div>{/if}
      </aside>
      <div class="list scroll">
        {#each shown as t (t.id)}
          {@const tier = tierOf(cur.game, t)}
          {@const r = rarityOf(cur.game, t)}
          {@const secret = t.hidden && t.earned === null}
          <button class="tro plain" class:got={t.earned !== null} data-f onclick={() => toast(secret ? 'A hidden trophy. Its name shows once you earn it.' : t.name + (t.desc ? ': ' + t.desc : ''), 5000)}>
            <span class="ic" class:grey={dimmed(t)}>
              {#if cur.source === 'minecraft'}
                <TrophyArt frame={mcFrame(tier)} src={bad[pic(t)] ? '' : pic(t)} dim={t.earned === null} />
              {:else if secret}
                {#if pic(t) && !bad[pic(t)]}<img class="veil" src={pic(t)} alt="" loading="lazy" onerror={() => (bad[pic(t)] = true)} />{/if}<span class="lock"><Icon name="lock" size={26} /></span>
              {:else if pic(t) && !bad[pic(t)]}
                <img src={pic(t)} alt="" loading="lazy" onerror={() => (bad[pic(t)] = true)} />
              {:else if OWN_ART[t.id] && cur.source === 'obsydyn'}
                <TrophyArt {tier} glyph={OWN_ART[t.id][0]} label={OWN_ART[t.id][1]} dim={t.earned === null} />
              {:else if x || gimg(cur)}
                <span class="cvr" class:off={t.earned === null}>{#if x}<Art g={x} />{:else}{@const u = gimg(cur) ?? ''}<img src={u} alt="" onerror={() => (bad[u] = true)} />{/if}</span><span class="tag"><Cup {tier} size={26} dim={t.earned === null} /></span>
              {:else}
                <TrophyArt {tier} dim={t.earned === null} />
              {/if}
            </span>
            <span class="txt"><span class="tn">{secret ? 'Hidden trophy' : t.name}</span><span class="td">{secret ? 'Keep playing to find out' : t.desc}</span></span>
            <span class="meta">
              <span class="rar">{r !== null ? (r < 1 ? r.toFixed(1) : Math.round(r)) + '% of players' : ''}</span>
              <span class="when">{t.earned !== null ? date(t.earned) : 'Not earned'}</span>
            </span>
            <Cup {tier} size={34} dim={t.earned === null} />
          </button>
        {:else}<div class="muted pad">Nothing here.</div>{/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .tr { position: absolute; inset: 0; z-index: 64; background: radial-gradient(80% 70% at 75% 0%, color-mix(in srgb, var(--ac) 22%, transparent), transparent 70%), linear-gradient(180deg, rgba(6, 7, 14, 0.9), rgba(4, 5, 10, 0.97)); backdrop-filter: blur(30px); display: flex; flex-direction: column; padding: 64px 96px 48px; gap: 28px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: translateY(14px); } }
  header { display: flex; align-items: center; gap: 24px; }
  .ttl { flex: 1; min-width: 0; }
  .h1 { font-size: 3.4rem; font-weight: 800; letter-spacing: -0.035em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2; padding-bottom: 4px; }
  .lvl { display: flex; align-items: center; gap: 18px; padding: 14px 26px 14px 16px; border-radius: 40px; position: relative; }
  .ring { width: 78px; height: 78px; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 6; }
  .ring .bg { stroke: rgba(255, 255, 255, 0.12); }
  .ring .fg { stroke: var(--ac); stroke-linecap: round; transition: stroke-dasharray 0.8s var(--ease); }
  .lvn { position: absolute; left: 16px; width: 78px; height: 78px; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; }
  .lvn small { font-size: 0.7rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
  .lvn b { font-size: 1.8rem; font-weight: 800; }
  .tiers { display: flex; gap: 18px; padding-left: 6px; }
  .tc { display: flex; align-items: center; gap: 7px; }
  .tc b { font-size: 1.25rem; font-weight: 750; font-variant-numeric: tabular-nums; }
  .sum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  .st { padding: 18px 24px; border-radius: 24px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); display: flex; flex-direction: column; gap: 2px; }
  .st b { font-size: 2rem; font-weight: 800; letter-spacing: -0.02em; }
  .st span { color: var(--dim); }
  .games { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: max-content; gap: 16px; align-content: start; padding: 8px; margin: -8px; }
  .row { display: flex; align-items: center; gap: 20px; padding: 14px 22px 14px 14px; border-radius: 28px; text-align: left; color: var(--ink); transition: transform 0.2s var(--ease), box-shadow 0.2s; }
  .row:focus { transform: scale(1.02); box-shadow: 0 0 0 3px #fff, 0 22px 50px rgba(0, 0, 0, 0.5); }
  .cov { width: 96px; height: 96px; border-radius: 20px; overflow: hidden; flex: none; position: relative; display: grid; place-items: center; background: rgba(255, 255, 255, 0.06); }
  .mid { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }
  .nm { font-size: 1.3rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { color: var(--dim); font-size: 0.95rem; } .sub b { color: var(--ink); }
  .bar { display: block; height: 7px; border-radius: 4px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--ac), var(--ac2, #9fb4ff)); }
  .bar.lg { height: 10px; border-radius: 5px; }
  .mini { display: flex; gap: 12px; flex: none; }
  .mini .tc b { font-size: 1rem; }
  .detail { flex: 1; min-height: 0; display: grid; grid-template-columns: 380px 1fr; gap: 40px; }
  .side { display: flex; flex-direction: column; gap: 16px; }
  .big { position: relative; width: 100%; aspect-ratio: 2 / 3; max-height: 420px; border-radius: 30px; overflow: hidden; box-shadow: 0 30px 70px rgba(0, 0, 0, 0.55); }
  .plat { position: absolute; right: 14px; top: 14px; width: 66px; height: 66px; border-radius: 50%; display: grid; place-items: center; background: rgba(8, 10, 20, 0.7); backdrop-filter: blur(10px); }
  .prog { display: flex; align-items: baseline; gap: 12px; } .prog b { font-size: 2.2rem; font-weight: 800; } .prog span { color: var(--dim); }
  .mini.col { flex-direction: column; gap: 8px; }
  .mini.col .tc span { flex: 1; color: var(--dim); }
  .filters { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
  .chip { height: 44px; padding: 0 18px; border-radius: 22px; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); color: var(--dim); font-weight: 650; }
  .chip.on { background: #fff; color: #0a0c14; }
  .chip:focus { box-shadow: 0 0 0 3px var(--ac); }
  .hint { color: var(--faint); font-size: 0.9rem; }
  .list { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 8px; margin: -8px; }
  .tro { display: flex; align-items: center; gap: 20px; padding: 14px 22px 14px 14px; border-radius: 24px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.06); text-align: left; color: var(--dim); transition: transform 0.18s var(--ease), box-shadow 0.18s; }
  .tro.got { background: rgba(255, 255, 255, 0.08); color: var(--ink); }
  .tro:focus { transform: scale(1.015); box-shadow: 0 0 0 3px #fff, 0 18px 40px rgba(0, 0, 0, 0.45); }
  .ic { width: 68px; height: 68px; flex: none; border-radius: 16px; overflow: hidden; background: rgba(255, 255, 255, 0.06); display: grid; place-items: center; }
  .ic { position: relative; }
  .ic img { width: 100%; height: 100%; object-fit: cover; }
  .ic.grey img { filter: grayscale(1) brightness(0.7); }
  .ic .veil { position: absolute; inset: 0; filter: grayscale(1) blur(9px) brightness(0.55); transform: scale(1.3); }
  .ic .lock { position: relative; }
  .cvr { position: absolute; inset: 0; display: block; }
  .cvr.off { filter: grayscale(1) brightness(0.6); }
  .tag { position: absolute; right: 2px; bottom: 2px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: rgba(8, 10, 20, 0.72); }
  .lock { color: var(--faint); }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .tn { font-size: 1.2rem; font-weight: 700; }
  .td { font-size: 0.98rem; color: var(--dim); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; font-size: 0.9rem; }
  .rar { color: var(--faint); }
  .when { font-weight: 650; }
  .tro:not(.got) .when { color: var(--faint); font-weight: 500; }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; max-width: 620px; padding: 40px 50px; border-radius: 34px; color: var(--dim); }
  .h3 { font-size: 1.6rem; font-weight: 750; color: var(--ink); }
  .spin { width: 34px; height: 34px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.15); border-top-color: #fff; animation: sp 0.9s linear infinite; }
  @keyframes sp { to { transform: rotate(360deg); } }
  .pad { padding: 20px; }
  .gi { width: 100%; height: 100%; object-fit: cover; }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .list > :global(*) { flex-shrink: 0; }
  .big .cup { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(circle, rgba(255, 255, 255, 0.08), transparent 70%); }
</style>
