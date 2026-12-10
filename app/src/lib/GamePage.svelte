<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, playSecs, lastPlayedText, playGame, pv, setP, srcLabel, openOv, toast, profile } from './state.svelte'
  import { t, duration } from './i18n'
  import { opts, pairs } from './Opt'
  import { api } from './api'
  import { hash } from './util'
  import { focusFirst } from './nav'

  const g = $derived(app.detailFor!)
  const run = $derived(app.running.find(r => r.game === g.id))
  const h = $derived(hash(g.id))
  // the demo library carries sample achievements, per-port settings, mods and worlds; real games show
  // only what Obsydyn actually knows, and emulator rows only for games that run in an emulator
  const demo = $derived(g.id.startsWith('demo:'))
  const ach = $derived(demo ? { u: 4 + (g.seed % 28), n: 12 + (g.seed % 28) + 8 } : null)
  const view = $derived(demo || g.page === 'emulator' ? g.page : 'standard')
  const week = $derived(Array.from({ length: 7 }, (_, i) => 14 + ((h >> (i * 3)) % 76)))
  const k = (key: string, d: string) => pv(`${g.id}:${key}`, d)
  const set = (key: string, v: string | boolean | number) => setP(`${g.id}:${key}`, String(v))

  const mods = $derived(g.page === 'minecraft' ? 40 + (g.seed % 120) : 0)
  const worlds = $derived([['Survival, day 214', 'Today'], ['Creative builds', 'Last week'], ['Hardcore', '2 months ago']])
  const slots = [0, 1, 2, 3]

  $effect(() => { g.id; setTimeout(() => focusFirst('[data-default]'), 80) })
  function leave() { app.detailFor = null }
  function close() { api.quitGame(g.id).then(() => toast('Asked the game to close…')) }
</script>

{#if g}
<section class="page">
  <div class="back"><Art {g} pos="62% 40%" full /></div>
  <div class="shade"></div>

  <div class="head">
    <button class="btn round plain-ring" data-f onclick={leave} aria-label={t('back')}><Icon name="left" size={28} /></button>
    <div class="eyebrow">{g.sub}</div>
    <h1 class="h1">{g.title}</h1>
    <div class="acts">
      <button class="btn primary" data-f data-default onclick={() => playGame(g)}><Icon name="play" size={26} />{run || playSecs(g) > 0 ? t('resume') : t('play')}</button>
      {#if run}
        <button class="btn" data-f onclick={close}><Icon name="x" size={24} />{t('quit')}</button>
        {#if run.force_offered}<button class="btn danger" data-f onclick={() => api.forceQuit(g.id)}>{t('force')}</button>{/if}
      {/if}
      <div class="facts">
        <span><b>{duration(playSecs(g))}</b>{t('played')} · {profile()?.name}</span>
        <span><b>{lastPlayedText(g) || t('never')}</b>{t('lastplayed')}</span>
        {#if !g.installed}<span><b>{t('missing')}</b></span>{/if}
      </div>
    </div>
  </div>

  <div class="grid scroll" class:one={!ach && !g.news}>
    {#if ach || g.news}
    <div class="col" data-col="l">
      {#if ach}
      <div class="card glass">
        <div class="eyebrow">{t('stats')}</div>
        <div class="big">{ach.u}<small> / {ach.n}</small></div>
        <div class="bar"><i style:width="{(ach.u / ach.n) * 100}%"></i></div>
        <div class="week">{#each week as v}<i style:height="{v}%"></i>{/each}</div>
        <div class="muted small">Per profile. Steam and RetroAchievements are read, others come later.</div>
      </div>
      {/if}
      {#if g.news}
        <div class="card glass"><div class="eyebrow">{t('news')}</div><div class="head2">{g.news}</div></div>
      {/if}
    </div>
    {/if}

    <div class="col wide" data-col="r">
      {#if view === 'minecraft'}
        <Row label="Mod loader" value={g.title.includes('Lunar') ? 'Lunar Client' : g.title.includes('Vanilla') ? 'Vanilla' : 'Fabric'} />
        <Row label="Mods" value="{mods} installed, 12 updates" kind="button" onclick={() => { app.tab = 'modrinth'; leave() }} />
        <Row label="Memory" kind="cycle" value={k('ram', '4 GB')} options={opts('2 GB', '4 GB', '6 GB', '8 GB', '12 GB')} onchange={v => set('ram', v)} desc="Per modpack. More memory helps big packs." />
        <Row label="Java" kind="cycle" value={k('java', '21')} options={opts('17', '21', '25')} onchange={v => set('java', v)} />
        <div class="worlds glass">
          <div class="eyebrow">Worlds</div>
          {#each worlds as w}<div class="w"><span>{w[0]}</span><span class="muted">{w[1]}</span></div>{/each}
        </div>
      {:else if view === 'recomp'}
        <Row label="Resolution scale" kind="cycle" value={k('scale', '2x')} options={opts('1x', '2x', '3x', '4x')} onchange={v => set('scale', v)} />
        <Row label="Widescreen" kind="toggle" on={k('wide', 'true') === 'true'} onchange={v => set('wide', v)} />
        <Row label="High resolution textures" kind="toggle" on={k('tex', 'false') === 'true'} onchange={v => set('tex', v)} />
        <Row label="Mods" value="Open folder" kind="button" onclick={() => toast('Opens the mods folder for this port')} />
        <Row label="Saves" value="Per profile, backed up" desc="Each profile has its own save. A dated backup is taken before every switch." />
        <Row label="Version" value="Update available" kind="button" desc="Updates are installed with RecompLauncher." onclick={() => toast('Open RecompLauncher to update this port')} />
      {:else if view === 'emulator'}
        <Row label="Emulator" value={g.sub.split(', ')[1] ?? 'RetroArch'} />
        <Row label="Internal resolution" kind="cycle" value={k('res', '2x')} options={opts('Native', '2x', '3x', '4x', '6x')} onchange={v => set('res', v)} />
        <Row label="Shader" kind="cycle" value={k('shader', 'None')} options={opts('None', 'CRT soft', 'Sharp bilinear', 'Smooth')} onchange={v => set('shader', v)} />
        <Row label="BIOS and files" value="Found" desc="You provide game files and BIOS. Obsydyn never downloads them." />
        <div class="worlds glass">
          <div class="eyebrow">Save states</div>
          <div class="slots">{#each slots as s}<button class="slot plain" data-f onclick={() => toast('Load state ' + (s + 1))}><Art {g} pos="{20 + s * 20}% 50%" /><span>{s < 3 ? `Slot ${s + 1}` : 'Empty'}</span></button>{/each}</div>
        </div>
      {:else}
        <Row label="Upscaling" kind="cycle" value={k('up', 'Default')} options={opts('Default', 'Off', 'FSR', 'Lossless Scaling')} onchange={v => set('up', v)} desc="Only options this machine supports are offered. Frame generation depends on the game and driver." />
        <Row label="FPS counter" kind="toggle" on={k('fps', 'false') === 'true'} onchange={v => set('fps', v)} />
        <Row label="Sharing" kind="cycle" value={k('share', 'Always allow')} options={opts('Always allow', 'Ask the owner', 'Block')} onchange={v => set('share', v)} desc="Whether other profiles may start this game." />
        <Row label="Guests" value={g.guestFriendly === null ? 'Not known' : g.guestFriendly ? 'Split screen works with a guest' : 'Second player needs an account'} />
      {/if}
      {#if view !== 'standard' && view !== 'launcher'}
        <Row label="Sharing" kind="cycle" value={k('share', 'Always allow')} options={opts('Always allow', 'Ask the owner', 'Block')} onchange={v => set('share', v)} />
      {/if}
    </div>
  </div>
</section>
{/if}

<style>
  .page { position: absolute; inset: 0; z-index: 20; animation: in 0.5s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.015); } }
  .back { position: absolute; inset: 0; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5, 6, 10, 0.78) 0%, rgba(5, 6, 10, 0.3) 46%, rgba(5, 6, 10, 0) 72%), linear-gradient(0deg, rgba(5, 6, 10, 0.95) 0%, rgba(5, 6, 10, 0.4) 40%, rgba(5, 6, 10, 0) 62%), linear-gradient(180deg, rgba(5, 6, 10, 0.5) 0%, rgba(5, 6, 10, 0) 22%); }
  .head { position: absolute; left: 150px; top: 150px; width: 1200px; display: flex; flex-direction: column; gap: 18px; }
  .head .h1 { font-size: 6rem; font-weight: 800; letter-spacing: -0.04em; line-height: 0.98; text-shadow: 0 8px 50px rgba(0, 0, 0, 0.5); }
  .btn.round.plain-ring { position: absolute; left: -62px; top: 0; width: 56px; height: 56px; padding: 0; }
  .head .eyebrow { margin-left: 0; }
  .head h1 { margin-left: 0; }
  .acts { display: flex; align-items: center; gap: 16px; margin-top: 8px; }
  .facts { display: flex; gap: 40px; margin-left: 24px; }
  .facts span { display: flex; flex-direction: column; gap: 4px; font-size: 0.9375rem; color: var(--faint); font-weight: 550; }
  .facts b { font-size: 1.25rem; color: var(--ink); font-weight: 650; }
  .grid { position: absolute; left: 96px; right: 96px; top: 520px; bottom: 56px; display: grid; grid-template-columns: 560px 1fr; gap: 28px; padding: 14px 20px 30px; margin: 0 -20px; align-content: start; }
  .grid.one { grid-template-columns: minmax(0, 1100px); }
  .col { display: flex; flex-direction: column; gap: 16px; }
  .card { border-radius: 32px; padding: 26px 30px; display: flex; flex-direction: column; gap: 12px; }
  .big { font-size: 3.2rem; font-weight: 760; letter-spacing: -0.03em; line-height: 1; }
  .big small { font-size: 1.4rem; color: var(--faint); font-weight: 600; }
  .bar { height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
  .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); border-radius: 4px; }
  .week { display: flex; align-items: flex-end; gap: 6px; height: 34px; }
  .week i { flex: 1; background: rgba(255, 255, 255, 0.22); border-radius: 3px; }
  .head2 { font-size: 1.375rem; font-weight: 650; line-height: 1.3; }
  .small { font-size: 0.9375rem; }
  .worlds { border-radius: 28px; padding: 22px 26px; display: flex; flex-direction: column; gap: 12px; }
  .w { display: flex; justify-content: space-between; font-size: 1.1875rem; font-weight: 600; padding: 4px 2px; }
  .slots { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .slot { position: relative; aspect-ratio: 16/10; border-radius: 18px; overflow: hidden; border: 1px solid var(--line); }
  .slot span { position: absolute; left: 10px; bottom: 8px; font-size: 0.9375rem; font-weight: 650; text-shadow: 0 1px 8px #000; }
</style>
