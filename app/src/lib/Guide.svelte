<script lang="ts">
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Keys from './Keys.svelte'
  import { app, closeOv, setG, setP, pv, pbool, gbool, gs, toast, addProfile, chooseProfile, loadGames, rescan } from './state.svelte'
  import { THEMES, THEME_IDS } from './theme'
  import { api } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { pairs } from './Opt'
  import { t } from './i18n'
  import { onMount } from 'svelte'
  import Family from './Family.svelte'
  import SetupPc from './SetupPc.svelte'

  type Step = { id: string; title: string; text: string; tour?: string[] }
  const hasProfile = app.profiles.length > 0
  const all: Step[] = [
    { id: 'welcome', title: t('guide.welcome'), text: t('guide.welcome.text') },
    ...(hasProfile ? [] : [{ id: 'profile', title: 'Who are you?', text: 'Every player has their own saves, look, favourites and play time. You can add more people later.' }]),
    { id: 'family', title: 'Your family', text: 'The first profile manages the family: a PIN keeps settings, approvals and extra time with you. Children get a daily time you can change any time.' },
    { id: 'pc', title: 'Set up this PC', text: 'Choose the account this PC opens into for the family. It can sign in by itself and go straight into Obsydyn. Your own account stays as it is.' },
    { id: 'startup', title: 'How should Obsydyn start?', text: 'These are the settings people usually want first. You can change them later in Settings, Startup.' },
    { id: 'look', title: 'Pick a look', text: 'Choose a theme. It can follow the seasons by itself.' },
    { id: 'tabs', title: 'Find your way around', text: 'The top bar holds your tabs. Move with the arrow keys or the D-pad, Q and E (or the shoulder buttons) switch tab.', tour: ['tab-home', 'tab-library', 'tab-minecraft', 'tab-modrinth', 'tab-emulation', 'tab-media', 'tab-store'] },
    { id: 'tools', title: 'Search, settings and profile', text: 'Search finds games and settings. The gear opens Settings. Your picture switches player. C or the guide button opens the control center.', tour: ['search', 'settings', 'avatar'] },
    { id: 'library', title: 'Bring in your games', text: 'Obsydyn looks for Steam, Epic, Minecraft, PC ports and emulator games, and starts them directly.' },
    { id: 'done', title: 'You are ready', text: 'Press A or Enter on a game to play. Press O on a game for options. You can run this guide again from Settings, Startup.' },
  ]
  // opened from Settings for one part only
  const only = app.guideAt; app.guideAt = ''
  const steps: Step[] = only ? all.filter(x => x.id === only) : all
  let i = $state(0)
  const s = $derived(steps[i])
  let name = $state('')
  let cx = $state(960), cy = $state(540), click = $state(0), showCur = $state(false)
  let ring = $state<{ x: number; y: number; w: number; h: number } | null>(null)
  let alive = true

  function stageRect() { const st = document.querySelector('.stage') as HTMLElement; const r = st.getBoundingClientRect(); return { r, k: r.width / 1920 } }
  function target(sel: string) {
    const el = document.querySelector<HTMLElement>(`[data-tour="${sel}"]`) ?? document.querySelector<HTMLElement>(sel)
    if (!el) return null
    const { r: sr, k } = stageRect(); const r = el.getBoundingClientRect()
    return { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k }
  }
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  async function run(tour: string[]) {
    showCur = true
    for (const sel of tour) {
      if (!alive || steps[i].tour !== tour) return
      const a = target(sel); if (!a) continue
      cx = a.x + a.w * 0.6; cy = a.y + a.h * 0.6; ring = a
      await wait(900); if (!alive || steps[i].tour !== tour) return
      click++; await wait(650)
    }
    ring = null; await wait(600)
    if (alive && steps[i].tour === tour) run(tour)
  }
  async function demoToggle(sel: string) {
    showCur = true; await wait(500)
    const el = document.querySelector<HTMLElement>(sel); if (!el) return
    const { r: sr, k } = stageRect(); const r = el.getBoundingClientRect()
    cx = (r.right - sr.left) / k - 80; cy = (r.top - sr.top) / k + r.height / k / 2
    await wait(900); click++; await wait(600); showCur = false
  }
  $effect(() => {
    const st = s; ring = null; showCur = false
    if (st.tour) { const tr = st.tour; setTimeout(() => run(tr), 500) }
    if (st.id === 'welcome') { showCur = true; cx = 1500; cy = 900; setTimeout(async () => { const b = document.querySelector<HTMLElement>('[data-default]'); if (!b || !alive) return; const { r: sr, k } = stageRect(); const r = b.getBoundingClientRect(); cx = (r.left - sr.left) / k + r.width / k * 0.55; cy = (r.top - sr.top) / k + r.height / k * 0.6; await wait(1100); click++; await wait(900); showCur = false }, 600) }
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  onMount(() => () => { alive = false })

  async function next() {
    if (s.id === 'profile') { const idx = await addProfile(name.trim() || 'Player', false); await chooseProfile(idx) }
    if (s.id === 'library' && !gbool('demo') && app.games.length === 0) await rescan()
    if (i < steps.length - 1) i++; else finish()
  }
  async function finish() { if (only) { closeOv('guide'); return } await setG('guide_done', 'true'); closeOv('guide'); toast('Welcome') }
  async function skip() { await setG('guide_done', 'true'); closeOv('guide') }
  async function demo() { await setG('demo', 'true'); await loadGames([]); app.sel = app.games[0]?.id ?? ''; toast('Demo library loaded') }
  async function autostart(v: boolean) { await setG('autostart', String(v)); await api.setAutostart(v) }
  async function fullscreen(v: boolean) { await setG('fullscreen', String(v)); await api.setFullscreen(v) }
  $effect(() => { backHandlers.guide = () => { if (i > 0) i--; else skip() }; return () => { delete backHandlers.guide } })
</script>

<div class="gd" data-ov class:dim={!s.tour}>
  {#if ring}<i class="ring" style:left="{ring.x - 8}px" style:top="{ring.y - 8}px" style:width="{ring.w + 16}px" style:height="{ring.h + 16}px"></i>{/if}

  <div class="card glass" class:low={!!s.tour}>
    <div class="dots">{#each steps as _, n}<i class:on={n === i} class:past={n < i}></i>{/each}</div>
    <div class="h1">{s.title}</div>
    <div class="lead">{s.text}</div>

    {#if s.id === 'profile'}
      <div class="field">{name || 'Your name'}<i class="caret"></i></div>
      <Keys bind:value={name} onenter={next} max={16} />
    {:else if s.id === 'family'}
      <Family />
    {:else if s.id === 'pc'}
      <SetupPc />
    {:else if s.id === 'startup'}
      <div class="rows">
        <Row label="Log in automatically" desc="Opens into the last profile. Profiles with a PIN still ask." kind="toggle" on={gbool('auto_login', true)} onchange={(v) => setG('auto_login', String(!!v))} />
        <Row label="Start when I sign in" desc="Obsydyn opens when this account signs in" kind="toggle" on={gbool('autostart')} onchange={(v) => autostart(!!v)} />
        <Row label="Fullscreen" kind="toggle" on={gbool('fullscreen', true)} onchange={(v) => fullscreen(!!v)} />
        <Row label="Startup animation" kind="cycle" value={gs('startup_anim', 'calm')} options={pairs([['calm', 'Calm'], ['fast', 'Fast'], ['off', 'Off']])} onchange={(v) => setG('startup_anim', String(v))} />
        <Row label="Language" kind="cycle" value={app.lang} options={pairs([['en', 'English'], ['de', 'Deutsch']])} onchange={(v) => { setG('lang', String(v)); app.lang = v as 'en' | 'de' }} />
      </div>
    {:else if s.id === 'look'}
      <div class="themes">{#each THEME_IDS as id}<button class="th" class:on={pv('theme', 'obsidian') === id} data-f onclick={() => setP('theme', id)} style="--a:{THEMES[id].pal[1]};--b:{THEMES[id].pal[2]};--c:{THEMES[id].pal[3]}"><i></i>{THEMES[id].name}</button>{/each}</div>
      <Row label="Follow the seasons" kind="toggle" on={pbool('auto_season')} onchange={(v) => setP('auto_season', String(v))} />
    {:else if s.id === 'library'}
      <div class="acts">
        <button class="btn" data-f data-default onclick={async () => { const n = await rescan(); toast(n ? `Found ${n} games` : 'No games found yet') }}><Icon name="refresh" size={24} />Find my games</button>
        <button class="btn" data-f onclick={demo}>Try the demo library</button>
      </div>
    {/if}

    <div class="nav">
      {#if i > 0}<button class="btn" data-f onclick={() => i--}><Icon name="left" size={22} />{t('back')}</button>{/if}
      <button class="btn primary" data-f data-default={['welcome', 'family', 'pc', 'startup', 'look', 'tabs', 'tools', 'done'].includes(s.id) ? '' : undefined} onclick={next}>{s.id === 'welcome' ? t('guide.start') : i === steps.length - 1 ? t('done') : t('next')}{#if i < steps.length - 1}<Icon name="right" size={22} />{/if}</button>
      {#if s.id === 'welcome'}<button class="btn" data-f onclick={skip}>{t('guide.later')}</button>{:else if i < steps.length - 1}<button class="btn" data-f onclick={skip}>{t('skip')}</button>{/if}
    </div>
  </div>

  {#if showCur}
    <div class="cur" style:left="{cx}px" style:top="{cy}px">
      {#key click}<i class="rip"></i>{/key}
      <svg viewBox="0 0 24 28" width="46" height="54"><path d="M3 2l17 12.5-7.3 1.3 4.4 8.2-3.2 1.7-4.4-8.2L3 22z" fill="#fff" stroke="#0a0c14" stroke-width="1.6" stroke-linejoin="round"/></svg>
    </div>
  {/if}
</div>

<style>
  .gd { position: absolute; inset: 0; z-index: 80; display: grid; place-items: center; }
  .gd.dim { background: rgba(4, 5, 9, 0.78); backdrop-filter: blur(30px); animation: in 0.5s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .card { width: 1040px; border-radius: 48px; padding: 48px 56px; display: flex; flex-direction: column; gap: 22px; animation: up 0.55s var(--ease); max-height: 960px; }
  .card.low { position: absolute; bottom: 70px; width: 980px; }
  @keyframes up { from { transform: translateY(26px); opacity: 0; } }
  .dots { display: flex; gap: 8px; } .dots i { width: 28px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.16); transition: all 0.4s var(--ease); }
  .dots i.past { background: rgba(255, 255, 255, 0.5); } .dots i.on { background: var(--ac); width: 56px; }
  .lead { font-size: 1.375rem; line-height: 1.5; color: var(--dim); }
  .rows { display: flex; flex-direction: column; gap: 10px; }
  .nav, .acts { display: flex; gap: 14px; margin-top: 6px; }
  .field { height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 0 30px; font-size: 1.75rem; font-weight: 600; }
  .caret { width: 3px; height: 34px; background: var(--ac); margin-left: 4px; animation: bl 1s steps(2) infinite; } @keyframes bl { 50% { opacity: 0; } }
  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .th { height: 96px; border-radius: 24px; display: flex; align-items: flex-end; padding: 14px 18px; font-size: 1.125rem; font-weight: 650; position: relative; overflow: hidden; background: linear-gradient(160deg, var(--a), #05060a); border: 1px solid var(--line); }
  .th i { position: absolute; right: -20px; top: -20px; width: 90px; height: 90px; border-radius: 50%; background: radial-gradient(var(--c), var(--b) 60%, transparent 70%); opacity: 0.8; }
  .th.on { box-shadow: inset 0 0 0 3px var(--ink); } .th:focus { transform: scale(1.05); }
  .ring { position: absolute; border-radius: 28px; border: 3px solid var(--ac); box-shadow: 0 0 0 9999px rgba(4, 5, 9, 0.55), 0 0 40px var(--ac); transition: all 0.7s var(--ease); pointer-events: none; }
  .cur { position: absolute; z-index: 5; pointer-events: none; transition: left 1s cubic-bezier(.5, 0, .2, 1), top 1s cubic-bezier(.5, 0, .2, 1); filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.5)); }
  .rip { position: absolute; left: -8px; top: -8px; width: 40px; height: 40px; border-radius: 50%; border: 3px solid #fff; opacity: 0; animation: rp 0.7s ease-out; }
  @keyframes rp { from { transform: scale(0.3); opacity: 0.9; } to { transform: scale(2.2); opacity: 0; } }
</style>
