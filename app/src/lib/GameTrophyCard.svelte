<script lang="ts">
  // The achievements of one game on its own page: how far you are, what is next, and where the list
  // comes from. A game with none of its own from its store still has Obsydyn's: from your play time
  // and, read from file names, sizes and dates only, from your saves.
  import Cup from './Cup.svelte'
  import Row from './Row.svelte'
  import { app, openOv, toast, profile } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api } from './api'
  import { tro, loadTrophies, done, tierOf, counts, TIERS, TIER_NAME, OWN_SUFFIX, ownProgress, rarityOf } from './trophies.svelte'
  import type { Game } from './types'
  import type { GameTrophies, Trophy } from './api'
  let { g }: { g: Game } = $props()

  $effect(() => { g.id; app.games.length; loadTrophies() })
  const lists = $derived((tro.list ?? []).filter(x => x.game === g.id || x.game === g.id + OWN_SUFFIX))
  const real = $derived(lists.find(x => x.game === g.id && x.source !== 'obsydyn'))
  const mine = $derived(lists.find(x => x.source === 'obsydyn'))
  const shown = $derived(real && real.source !== 'online' ? [real, ...(mine ? [mine] : [])] : mine ? [mine] : [])
  const prog = $derived(ownProgress(g, app.running.find(r => r.game === g.id)?.elapsed_secs ?? 0))
  const pct = (x: GameTrophies) => (x.list.length ? Math.round((done(x) / x.list.length) * 100) : 0)
  const next = (x: GameTrophies): Trophy[] => x.list.filter(t => t.earned === null && !t.hidden).sort((a, b) => (rarityOf(x.game, b) ?? 0) - (rarityOf(x.game, a) ?? 0)).slice(0, 4)
  const label = (x: GameTrophies) => (x.source === 'obsydyn' ? tr('Obsydyn trophies') : x.source === 'epic' ? 'Epic Games' : x.source === 'xbox' ? 'Xbox' : x.source === 'retro' ? 'RetroAchievements' : x.source === 'gog' ? 'GOG' : x.source === 'rpcs3' ? 'PlayStation 3' : x.source === 'minecraft' ? 'Minecraft' : 'Steam')
  const bar = (t: Trophy) => { const p = prog[t.id]; return p ? Math.round((p[0] / p[1]) * 100) : -1 }
  const epicOnly = $derived(g.source === 'epic' && real?.source === 'online')
  function room(x: GameTrophies) { tro.open = x.game; openOv('trophies') }
</script>

<div class="gt">
  {#if !tro.list}
    <div class="ph lg-inset"><span class="spin"></span>{tr('Reading your achievements…')}</div>
  {:else if !shown.length}
    <div class="ph lg-inset">{tr('No achievements yet. Play this game for a while: Obsydyn\'s own show up here as you go.')}</div>
  {/if}
  {#each shown as x (x.game)}
    {@const c = counts([x])}
    <section class="blk lg-inset">
      <header>
        <div><small>{label(x)}</small><b>{tf('{0} of {1} earned', done(x), x.list.length)}</b></div>
        <span class="tiers">{#each TIERS.slice(1) as t}<span title={TIER_NAME[t]}><Cup tier={t} size={26} dim={!c[t]} /><i>{c[t]}</i></span>{/each}</span>
      </header>
      <span class="pb"><i style:width="{pct(x)}%"></i></span>
      {#if next(x).length}
        <div class="nx">
          <small>{tr('Next')}</small>
          {#each next(x) as t (t.id)}
            {@const b = x.source === 'obsydyn' ? bar(t) : -1}
            <div class="it"><Cup tier={tierOf(x.game, t)} size={26} dim /><span class="tx"><b>{t.name}</b><em>{t.desc}</em>{#if b >= 0}<span class="mini"><i style:width="{b}%"></i></span>{/if}</span></div>
          {/each}
        </div>
      {/if}
      <button class="lg-pill sm" data-f type="button" onclick={() => room(x)}>{tr('Open the trophy room')}</button>
      {#if x.source === 'epic'}<div class="note">{tr('Epic achievements are read from Epic\'s unofficial service. Epic can change it without notice, and then they stop showing here.')}</div>{/if}
    </section>
  {/each}
  {#if epicOnly}
    <div class="note">{app.offline ? tr('Offline: the Epic list needs the internet once.') : tr('This game\'s Epic achievements are listed, but Obsydyn cannot see which ones you have. Sign in to Epic in Settings, Accounts. This is unofficial and can stop working.')}</div>
    <Row label="Epic Games" desc="Sign in on Epic's own page. Obsydyn never sees your password." kind="button" value="Sign in" onclick={() => api.epicSignin().catch(e => toast(String(e)))} />
  {/if}
  {#if mine}<div class="note">{tr('Obsydyn trophies come from your play time and the dates and sizes of your save files. Obsydyn never opens a game\'s memory or save contents.')}</div>{/if}
</div>

<style>
  .gt { display: flex; flex-direction: column; gap: 14px; }
  .ph, .blk { padding: 22px 26px; border-radius: 26px; }
  .ph { display: flex; gap: 14px; align-items: center; color: var(--dim); font-size: 1.125rem; line-height: 1.4; }
  .blk { display: flex; flex-direction: column; gap: 14px; align-items: flex-start; }
  header { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
  header div { display: flex; flex-direction: column; gap: 3px; }
  header small, .nx > small { font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--faint); font-weight: 700; }
  header b { font-size: 1.375rem; font-weight: 650; }
  .tiers { display: flex; gap: 14px; }
  .tiers span { display: inline-flex; align-items: center; gap: 6px; }
  .tiers i { font-style: normal; font-weight: 650; font-size: 1.0625rem; }
  .pb { width: 100%; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .pb i, .mini i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #8b7bff, #4fb6ff); transition: width 0.5s var(--ease); }
  .nx { width: 100%; display: flex; flex-direction: column; gap: 10px; }
  .it { display: flex; gap: 14px; align-items: center; }
  .tx { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
  .tx b { font-size: 1.125rem; font-weight: 600; }
  .tx em { font-style: normal; font-size: 1rem; color: var(--dim); line-height: 1.3; }
  .mini { display: block; height: 5px; max-width: 320px; margin-top: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .blk .lg-pill { height: 48px; padding: 0 22px; }
  .note { font-size: 0.9375rem; color: var(--faint); line-height: 1.4; padding: 0 6px; }
</style>
