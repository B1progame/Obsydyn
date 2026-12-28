<script lang="ts">
  // The signed-in player's own choices for games: the name and language every game gets (a game page can
  // still say otherwise), and whether the platform accounts on this PC are theirs.
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { app, closeOv, pid, setP, profile, loadPlay } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, raw, LANGS } from './lang.svelte'

  const langOpts = $derived([{ v: '', l: tr("Follow Obsydyn's language") }, ...LANGS.map(([v, l]) => ({ v, l }))])
  let asking = $state(false)
  let mine = $state(false)
  const several = $derived(app.profiles.filter(p => p.kind.kind === 'full').length > 1)
  const name = $derived(app.ps['pname'] || profile()?.name || '')

  $effect(() => { const who = pid(); if (who != null) api.accountData(who).then(d => (mine = d.mine)).catch(() => {}) })
  $effect(() => { backHandlers.playergames = () => closeOv('playergames'); setTimeout(() => focusFirst('.pg [data-f]'), 60); return () => { delete backHandlers.playergames } })

  async function setMine(on: boolean) {
    const who = pid()
    if (who == null) return
    await api.accountOwnerSet(who, on)
    mine = on
    loadPlay()
  }
</script>

<div class="pg lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Games and accounts')}>
  <div class="panel lg" data-ov>
    <div class="lg-title">{tf('{0} in games', raw(profile()?.name ?? ''))}</div>
    <div class="lg-sub">{tr('What games get when you play. A game page can say otherwise. The game is as before again after you quit.')}</div>
    <Row label="Your name in games" desc={app.ps['pname'] ? '' : tr('Uses the profile name')} kind="button" value={raw(name)} onclick={() => (asking = true)} />
    <Row label="Your language in games" kind="cycle" value={app.ps['glang_all'] ?? ''} options={langOpts} onchange={v => setP('glang_all', String(v))} />
    {#if several}
      <Row label="The accounts on this PC are mine" desc="Play time and achievements from Steam, Epic, Xbox and other accounts count for one player only. Everyone else gets what happened while they played themselves." kind="toggle" on={mine} onchange={v => setMine(!!v)} />
    {/if}
    {#if mine}
      <Row label="Play time from other launchers" desc="Hours that Steam, Epic, Modrinth and other launchers counted are part of a game's total, also in Wrapped's figure for all time when you share it. Never in limits, week charts, streaks or trophies." kind="toggle" on={app.ps['import_playtime'] !== 'off'} onchange={async v => { await setP('import_playtime', v ? '' : 'off'); loadPlay() }} />
    {/if}
    <div class="foot"><button class="lg-pill pri" data-f onclick={() => closeOv('playergames')}><Icon name="check" size={24} />{tr('Done')}</button></div>
  </div>
</div>
{#if asking}<AskText title="Your name in games" desc="Leave it empty to use the profile name." value={app.ps['pname'] ?? ''} placeholder={profile()?.name ?? ''} saveLabel="Save" onsave={v => setP('pname', v.trim())} onclose={() => (asking = false)} />{/if}

<style>
  .pg { position: absolute; inset: 0; z-index: 71; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .panel { width: min(760px, 1804.8px); max-height: 972px; overflow-y: auto; padding: 28px; }
  .lg-sub { margin: 4px 0 14px; }
  .foot { display: flex; justify-content: flex-end; margin-top: 16px; }
</style>
