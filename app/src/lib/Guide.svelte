<script lang="ts">
  import PadBtn from './PadBtn.svelte'
  import HintText from './HintText.svelte'
  import { LANG_CHOICES, setLanguage, tr } from './lang.svelte'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import OnlineAccount from './OnlineAccount.svelte'
  import Logo from './Logo.svelte'
  import Row from './Row.svelte'
  import Keys from './Keys.svelte'
  import { app, closeOv, openOv, setG, setP, pv, pbool, gbool, gs, toast, addProfile, chooseProfile, loadGames, rescan } from './state.svelte'
  import { THEMES, THEME_IDS } from './theme'
  import { api } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { pairs } from './Opt'
  import { t } from './i18n'
  import { onMount, untrack } from 'svelte'
  import Family from './Family.svelte'
  import { COLOR_MODES } from './access.svelte'
  import SetupPc from './SetupPc.svelte'
  import Scene from './SetupScene.svelte'
  import Language from './SetupLanguage.svelte'
  import { net, watchDevices } from './devices.svelte'

  type Step = { id: string; label: string; icon: string; title: string; text: string; tour?: string[] }
  const hasProfile = app.profiles.length > 0
  const all: Step[] = [
    { id: 'welcome', label: 'Welcome', icon: 'gem', title: t('guide.welcome'), text: t('guide.welcome.text') },
    { id: 'language', label: 'Language', icon: 'globe', title: '', text: '' },
    { id: 'network', label: 'Network', icon: 'wifi', title: 'Connect to the internet', text: 'Needed for updates, stores and friends. A cable connects by itself; for Wi-Fi pick your network and type the password on the on-screen keyboard. You can also do this later.' },
    ...(hasProfile ? [] : [{ id: 'profile', label: 'Profile', icon: 'user', title: 'Who are you?', text: 'Every player has their own saves, look, favourites and play time. You can add more people later.' }]),
    { id: 'family', label: 'Family', icon: 'users', title: 'Your family', text: 'The first profile manages the family: a PIN keeps settings, approvals and extra time with you. Children get a daily time you can change any time.' },
    { id: 'access', label: 'Easy to see', icon: 'eye', title: 'Make it easy to see', text: 'Bigger text, colours that work for colour blindness, and calmer motion. A screen reader such as Narrator or Orca reads the item that is selected. You can change all of this later in Settings, Look.' },
    { id: 'pc', label: 'This PC', icon: 'monitor', title: 'Set up this PC', text: 'Choose the account this PC opens into for the family. It can sign in by itself and go straight into Obsydyn. Your own account stays as it is.' },
    { id: 'startup', label: 'Startup', icon: 'power', title: 'How should Obsydyn start?', text: 'These are the settings people usually want first. You can change them later in Settings, Startup.' },
    { id: 'look', label: 'Look', icon: 'palette', title: 'Pick a look', text: 'Choose a theme. It can follow the seasons by itself.' },
    { id: 'tabs', label: 'Tabs', icon: 'home', title: 'Find your way around', text: 'The top bar holds your tabs. Move with the arrow keys or the D-pad, Q and E (or the shoulder buttons) switch tab.', tour: ['tab-home', 'tab-media', 'tab-store'] },
    { id: 'tools', label: 'Tools', icon: 'sliders', title: 'Search, settings and profile', text: 'Search finds games and settings. The gear opens Settings. Your picture switches player. [guide] opens the control center. During a game on Windows, hold Esc for 3 seconds.', tour: ['search', 'settings', 'avatar'] },
    { id: 'library', label: 'Games', icon: 'library', title: 'Bring in your games', text: 'Obsydyn looks for Steam, Epic, Minecraft, PC ports and emulator games, and starts them directly.' },
    // optional: Next skips it
    { id: 'online', label: 'Online', icon: 'users', title: 'Friends, if you like', text: 'Link an account to see which friends are online and to chat. You can skip this and do it later in Settings, Accounts.' },
    { id: 'done', label: 'Ready', icon: 'check', title: 'You are ready', text: 'Press [a] on a game to play. Press [y] on a game for options. You can run this guide again from Settings, Startup.' },
  ]
  // opened from Settings for one part only
  const only = app.guideAt; app.guideAt = ''
  const steps: Step[] = only ? all.filter(x => x.id === only) : all
  let i = $state(0)
  let dir = $state<'fwd' | 'back'>('fwd')
  let pick = $state(false)
  let found = $state(-1)
  const s = $derived(steps[i])
  const last = $derived(i === steps.length - 1)
  const pct = $derived(((i + 1) / steps.length) * 100)
  let name = $state('')
  let cx = $state(960), cy = $state(540), click = $state(0), showCur = $state(false)
  let ring = $state<{ x: number; y: number; w: number; h: number } | null>(null)
  let alive = true

  const SOURCES: [string, string][] = [['Steam', 'gauge'], ['Epic Games', 'bolt'], ['Minecraft', 'cube'], ['PC ports', 'desktop'], ['Emulators', 'pad']]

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
  $effect(() => {
    const st = s; ring = null; showCur = false
    if (st.tour) { const tr = st.tour; setTimeout(() => run(tr), 500) }
    // a controller types on the on-screen keyboard; a keyboard goes straight to the buttons
    const sel = st.id === 'profile' && untrack(() => app.input) === 'pad' ? '.rhs [data-f]' : '[data-default]'
    setTimeout(() => focusFirst(sel), 120)
  })
  onMount(() => { const stop = watchDevices(); return () => { alive = false; stop?.() } })

  function go(n: number) { dir = n > i ? 'fwd' : 'back'; i = n }
  async function next() {
    if (s.id === 'profile') { const idx = await addProfile(name.trim() || 'Player', false); if (idx < 0) return; await chooseProfile(idx) }
    if (s.id === 'language') await setG('lang', app.lang)
    if (s.id === 'library' && app.games.length === 0) await rescan()
    if (i < steps.length - 1) go(i + 1); else finish()
  }
  function prev() { if (i > 0) go(i - 1) }
  async function finish() { if (only) { closeOv('guide'); return } await setG('guide_done', 'true'); closeOv('guide'); toast('Welcome') }
  async function skip() { await setG('guide_done', 'true'); closeOv('guide') }
  async function autostart(v: boolean) { try { await api.setAutostart(v); await setG('autostart', String(v)) } catch (e) { toast(String(e), 7000) } }
  // the recorder is off until the person says yes here
  async function record(v: boolean) { try { await api.recorderSet(v); app.g['recorder'] = v ? 'on' : 'off' } catch (e) { toast(String(e)) } }
  async function fullscreen(v: boolean) { await setG('fullscreen', String(v)); await api.setFullscreen(v) }
  async function scan() { const n = await rescan(); found = n; toast(n ? `Found ${n} games` : 'No games found yet') }
  $effect(() => { backHandlers.guide = () => { if (pick) pick = false; else if (i > 0) prev(); else skip() }; return () => { delete backHandlers.guide } })

  const primaryLabel = $derived(s.id === 'welcome' ? t('guide.start') : last ? t('done') : t('next'))
  const plain = $derived(s.id === 'library' && !(found > 0 || app.games.length > 0))
</script>

{#snippet actions(primary: boolean)}
  <div class="acts">
    <button class="lg-pill lg-float" class:pri={primary} data-f data-entry data-default={s.id === 'library' ? undefined : ''} onclick={next}>{primaryLabel}{#if !last}<Icon name="right" size={22} />{/if}</button>
  </div>
  <div class="sub">
    {#if i > 0}<button class="qb lg-pill sm quiet" data-f onclick={prev}><Icon name="left" size={20} />{t('back')}</button>{/if}
    {#if s.id === 'welcome'}<button class="qb lg-pill sm quiet" data-f onclick={skip}>{t('guide.later')}</button>{:else if !last}<button class="qb lg-pill sm quiet" data-f onclick={skip}>{t('skip')}</button>{/if}
  </div>
{/snippet}

<div class="gd" data-ov class:tourbg={!!s.tour}>
  {#if !s.tour}<Scene />{/if}
  {#if ring}<i class="ring" style:left="{ring.x - 8}px" style:top="{ring.y - 8}px" style:width="{ring.w + 16}px" style:height="{ring.h + 16}px"></i>{/if}

  {#if s.tour}
    <!-- the tour looks at the real top bar, so the card stays low and small -->
    {#key s.id}
      <div class="dock lg {dir}">
        <div class="dl">
          <div class="eyebrow">{tr(s.label)} · {i + 1} / {steps.length}</div>
          <div class="dt">{tr(s.title)}</div>
          <p class="dp"><HintText text={s.text} /></p>
        </div>
        <div class="da">
          <button class="lg-pill pri" data-f data-default onclick={next}>{primaryLabel}<Icon name="right" size={22} /></button>
          <div class="sub">
            <button class="qb lg-pill sm quiet" data-f onclick={prev}><Icon name="left" size={20} />{t('back')}</button>
            <button class="qb lg-pill sm quiet" data-f onclick={skip}>{t('skip')}</button>
          </div>
        </div>
        <i class="dtrack"><i style:width="{pct}%"></i></i>
      </div>
    {/key}
  {:else}
    <header class="top">
      <div class="brand"><Logo size={40} /><span>Obsydyn</span></div>
      {#if steps.length > 1}
        <div class="prog">
          <div class="pl"><span>{tr(s.label)}</span><span>{i + 1} / {steps.length}</span></div>
          <div class="track"><i style:width="{pct}%"></i></div>
        </div>
      {/if}
    </header>

    {#if s.id === 'language'}
      {#key s.id}<Language bind:pick hasBack={i > 0} onnext={next} onback={prev} onskip={skip} />{/key}
    {:else if s.id === 'welcome'}
      {#key s.id}
        <section class="mid {dir}">
          <div class="gem"><Logo size={168} glow /></div>
          <h1 class="h1 big">{t('guide.welcome')}</h1>
          <p class="lead">{t('guide.welcome.text')}</p>
          {@render actions(true)}
        </section>
      {/key}
    {:else if s.id === 'done'}
      {#key s.id}
        <section class="mid {dir}">
          <svg class="okring" viewBox="0 0 120 120" width="150" height="150" aria-hidden="true"><circle cx="60" cy="60" r="54" /><path d="M38 62l16 16 30-34" /></svg>
          <h1 class="h1 big">{tr(s.title)}</h1>
          <p class="lead"><HintText text={s.text} /></p>
          {@render actions(true)}
          <button class="lg-pill" data-f onclick={() => openOv('calib')}>Set up picture (optional)</button>
        </section>
      {/key}
    {:else}
      {#key s.id}
        <section class="two {dir}">
          <div class="lhs" data-col="lhs">
            <div class="ico lg-orb"><Icon name={s.icon} size={34} /></div>
            <h1 class="h1">{tr(s.title)}</h1>
            <p class="lead"><HintText text={s.text} /></p>
            {@render actions(s.id !== 'library' || !plain)}
          </div>
          <div class="rhs scroll" data-col="rhs" class:center={s.id === 'library'}>
            {#if s.id === 'network'}
            <div class="rows">
              <Row label={app.offline ? 'Offline mode' : net.online ? 'Connected' : 'No connection'} desc="Networks, passwords and signal" kind="button" value="Wi-Fi and cable" onclick={() => openOv('network')} />
            </div>
          {:else if s.id === 'profile'}
              <div class="field lg-field"><TextCaret value={name} placeholder="Your name" /></div>
              <Keys bind:value={name} onenter={next} max={16} />
            {:else if s.id === 'family'}
              <Family />
            {:else if s.id === 'access'}
              <div class="rows">
                <Row label="Large text" desc="Bigger text and buttons everywhere." kind="toggle" on={parseFloat(pv('text_scale', '1')) >= 1.2} onchange={v => setP('text_scale', v ? '1.4' : '1')} />
                <Row label="Colour vision" desc="Accent and status colours that stay apart." kind="cycle" value={pv('cvd', 'off')} options={COLOR_MODES} onchange={v => setP('cvd', String(v))} />
                <Row label="High contrast" kind="toggle" on={pv('contrast', 'normal') === 'high'} onchange={v => setP('contrast', v ? 'high' : 'normal')} />
                <Row label="Reduce motion" kind="toggle" on={pbool('reduce_motion')} onchange={v => setP('reduce_motion', String(v))} />
              </div>
            {:else if s.id === 'pc'}
              <SetupPc />
            {:else if s.id === 'startup'}
              <div class="rows">
                <Row label="Log in automatically" desc="Opens into the last profile. Profiles with a PIN still ask." kind="toggle" on={gbool('auto_login', false)} onchange={(v) => setG('auto_login', String(!!v))} />
                <Row label="Start when I sign in" desc="Obsydyn opens when this account signs in" kind="toggle" on={gbool('autostart')} onchange={(v) => autostart(!!v)} />
                <Row label="Record games in the background" desc="Notes which games you play and how long programs are used, also when Obsydyn is closed. Everything stays on this PC." kind="toggle" on={gs('recorder') === 'on'} onchange={(v) => record(!!v)} />
                <Row label="Fullscreen" kind="toggle" on={gbool('fullscreen', true)} onchange={(v) => fullscreen(!!v)} />
                <Row label="Startup animation" kind="cycle" value={gs('startup_anim', 'calm')} options={pairs([['calm', 'Calm'], ['fast', 'Fast'], ['off', 'Off']])} onchange={(v) => setG('startup_anim', String(v))} />
                <Row label="Language" kind="cycle" value={app.lang} options={pairs(LANG_CHOICES)} onchange={(v) => { setG('lang', String(v)); setLanguage(String(v)).then(() => (app.lang = String(v))) }} />
              </div>
            {:else if s.id === 'look'}
              <div class="themes">{#each THEME_IDS as id}<button class="th lg-inset" class:on={pv('theme', 'obsidian') === id} data-f onclick={() => setP('theme', id)} style="--a:{THEMES[id].pal[1]};--b:{THEMES[id].pal[2]};--c:{THEMES[id].pal[3]}"><i></i><span>{THEMES[id].name}</span>{#if pv('theme', 'obsidian') === id}<b><Icon name="check" size={20} /></b>{/if}</button>{/each}</div>
              <Row label="Follow the seasons" kind="toggle" on={pbool('auto_season')} onchange={(v) => setP('auto_season', String(v))} />
            {:else if s.id === 'online'}
              <OnlineAccount setup />
            {:else if s.id === 'library'}
              <ul class="srcs">{#each SOURCES as [n, ic]}<li><Icon name={ic} size={26} /><span>{tr(n)}</span></li>{/each}</ul>
              <div class="scanrow">
                <button class="lg-pill lg-float" class:pri={plain} data-f data-default onclick={scan}><Icon name="refresh" size={24} />Find my games</button>
                {#if found >= 0 || app.games.length > 0}<span class="cnt"><Icon name="check" size={22} />{found >= 0 ? found : app.games.length} games</span>{/if}
              </div>
            {/if}
          </div>
        </section>
      {/key}
    {/if}

    <footer class="keys" aria-hidden="true">
      <span><PadBtn k="a" />{t('select')}</span>
      <span><PadBtn k="b" />{t('back')}</span>
    </footer>
  {/if}

  {#if showCur}
    <div class="cur" style:left="{cx}px" style:top="{cy}px">
      {#key click}<i class="rip"></i>{/key}
      <svg viewBox="0 0 24 28" width="46" height="54"><path d="M3 2l17 12.5-7.3 1.3 4.4 8.2-3.2 1.7-4.4-8.2L3 22z" fill="#fff" stroke="#0a0c14" stroke-width="1.6" stroke-linejoin="round"/></svg>
    </div>
  {/if}
</div>

<style>
  .gd { position: absolute; inset: 0; z-index: 80; }

  /* header: brand and the slim progress line */
  .top { position: absolute; left: 120px; right: 120px; top: 64px; display: flex; align-items: center; justify-content: space-between; gap: 80px; z-index: 2; }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 1.375rem; font-weight: 700; letter-spacing: 0.02em; }
  .prog { width: 640px; }
  .pl { display: flex; justify-content: space-between; font-size: 1.0625rem; font-weight: 600; color: var(--dim); margin-bottom: 14px; }
  .pl span:last-child { font-variant-numeric: tabular-nums; color: var(--faint); }
  .track { height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .track i { display: block; height: 100%; border-radius: 2px; background: linear-gradient(90deg, var(--ac), var(--ac2)); box-shadow: 0 0 18px color-mix(in srgb, var(--ac) 70%, transparent); transition: width 0.7s var(--ease); }

  /* hints for the main keys */
  .keys { position: absolute; left: 120px; bottom: 56px; display: flex; gap: 36px; font-size: 1.0625rem; color: var(--faint); }
  .keys span { display: flex; align-items: center; gap: 12px; }

  /* centred steps: welcome and ready */
  .mid { position: absolute; inset: 150px 0 110px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 26px; }
  .mid .lead { max-width: 820px; text-wrap: balance; }
  .mid .acts { margin-top: 18px; }
  .gem { margin-bottom: 14px; animation: gem 7s ease-in-out infinite alternate; }
  .h1.big { font-size: 5rem; letter-spacing: -0.035em; }
  .okring { color: var(--ac); }
  .okring circle { fill: none; stroke: rgba(255, 255, 255, 0.14); stroke-width: 2; }
  .okring path { fill: none; stroke: var(--ac); stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 90; stroke-dashoffset: 90; animation: draw 0.9s 0.35s var(--ease) forwards; filter: drop-shadow(0 0 14px color-mix(in srgb, var(--ac) 70%, transparent)); }

  /* two columns: the words, and what to do */
  .two { position: absolute; inset: 150px 120px 110px; display: grid; grid-template-columns: 560px 1fr; gap: 110px; align-items: center; }
  .lhs { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
  .ico { --s: 72px; color: var(--ac); }
  .h1 { font-size: 3.5rem; line-height: 1.08; text-wrap: balance; }
  .lead { font-size: 1.4375rem; line-height: 1.5; color: var(--dim); margin: 0; text-wrap: pretty; }
  .acts { display: flex; gap: 16px; margin-top: 14px; }
  .sub { display: flex; gap: 6px; margin-left: 0; }
  .rhs { display: flex; flex-direction: column; gap: 16px; max-height: 980px; padding: 90px 96px; margin: -90px -96px; min-width: 0; align-self: center; }
  .rhs.center { align-self: center; }
  .rows { display: flex; flex-direction: column; gap: 12px; }
  .field { height: 92px; border-radius: 46px; padding: 0 40px; font-size: 2.125rem; font-weight: 600; flex: none; word-break: normal; }

  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 4px; }
  .th { height: 150px; border-radius: 30px; display: flex; align-items: flex-end; padding: 18px 20px; font-size: 1.25rem; font-weight: 650; position: relative; overflow: hidden; background: linear-gradient(160deg, var(--a), #05060a 85%); }
  .th i { position: absolute; right: -26px; top: -26px; width: 110px; height: 110px; border-radius: 50%; background: radial-gradient(var(--c), var(--b) 60%, transparent 70%); opacity: 0.85; }
  .th span { position: relative; }
  .th b { position: absolute; left: 16px; top: 16px; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: #fff; color: #0a0c14; }
  .th.on { box-shadow: inset 0 0 0 3px var(--ink); }
  .th:focus { color: var(--ink); background: linear-gradient(160deg, var(--a), #05060a 85%); box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.5), 0 0 46px color-mix(in srgb, var(--ac) 58%, transparent); }

  .srcs { list-style: none; display: flex; flex-direction: column; gap: 0; margin-bottom: 8px; }
  .srcs li { display: flex; align-items: center; gap: 22px; height: 78px; font-size: 1.5rem; font-weight: 600; border-bottom: 1px solid var(--line); color: var(--ink); }
  .srcs li :global(svg) { color: var(--ac); }
  .scanrow { display: flex; align-items: center; gap: 28px; margin-top: 16px; }
  .cnt { display: flex; align-items: center; gap: 12px; font-size: 1.375rem; font-weight: 600; color: #7ee2a8; }

  /* the tour card */
  .dock { position: absolute; left: max(48px, calc((100% - 1520px) / 2)); right: max(48px, calc((100% - 1520px) / 2)); bottom: 56px; padding: 36px 48px 40px; display: flex; align-items: center; justify-content: space-between; gap: 60px; overflow: hidden; }
  .dl { max-width: 960px; min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 10px; }
  .dt { font-size: 2.25rem; font-weight: 720; letter-spacing: -0.02em; line-height: 1.12; text-wrap: balance; overflow-wrap: anywhere; }
  .dp { margin: 0; font-size: 1.25rem; line-height: 1.5; color: var(--dim); }
  .da { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
  .da .sub { margin-left: 0; }
  .dtrack { position: absolute; left: 0; right: 0; top: 0; height: 4px; background: rgba(255, 255, 255, 0.1); }
  .dtrack i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); transition: width 0.7s var(--ease); }

  /* between steps */
  .two, .mid, .dock { animation: st-fwd 0.6s var(--ease); }
  .two.back, .mid.back, .dock.back { animation-name: st-back; }
  @keyframes st-fwd { from { opacity: 0; transform: translateX(48px); } }
  @keyframes st-back { from { opacity: 0; transform: translateX(-48px); } }
  @keyframes gem { to { transform: translateY(-10px); } }
  @keyframes draw { to { stroke-dashoffset: 0; } }

  .ring { position: absolute; border-radius: 28px; border: 3px solid var(--ac); box-shadow: 0 0 0 9999px rgba(4, 5, 9, 0.55), 0 0 40px var(--ac); transition: all 0.7s var(--ease); pointer-events: none; }
  .cur { position: absolute; z-index: 5; pointer-events: none; transition: left 1s cubic-bezier(.5, 0, .2, 1), top 1s cubic-bezier(.5, 0, .2, 1); filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.5)); }
  .rip { position: absolute; left: -8px; top: -8px; width: 40px; height: 40px; border-radius: 50%; border: 3px solid #fff; opacity: 0; animation: rp 0.7s ease-out; }
  @keyframes rp { from { transform: scale(0.3); opacity: 0.9; } to { transform: scale(2.2); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .two, .mid, .dock, .gem { animation: none; }
    .okring path { animation: none; stroke-dashoffset: 0; }
    .track i, .dtrack i, .ring { transition: none; }
  }
</style>
