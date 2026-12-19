<script lang="ts">
  import { getPads } from './padsrc.svelte'
  // Remap buttons: press the button to change, then press the button it should become.
  // One layout for the profile, and an own layout for single games.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, toast, pbool, setP } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  import { tr, tf } from './lang.svelte'
  import { pairs } from './Opt'
  import { CTL, NINTENDO, nameOf, changes, globalLayout, layoutFor, hasOwn, saveLayout, removeOwn, type Ctl, type Layout } from './remap'
  import { remapState, buzz } from './padfx.svelte'
  import ControllerFx from './ControllerFx.svelte'
  import { glyphSvg } from './glyphs'

  let showWhere = $state(false)
  const GX: Record<string, string> = { select: 'view', start: 'menu' }
  const GP: Record<string, string> = { a: 'cross', b: 'circle', x: 'square', y: 'triangle', lb: 'l1', rb: 'r1', lt: 'l2', rt: 'r2', select: 'create', start: 'options' }
  const OK = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start']
  /** the drawn symbol of a button, in the style of the controller in hand; null where there is none */
  const sym = (c: Ctl, h = 84) => (OK.includes(c) ? glyphSvg(ps ? 'ps' : 'xbox', ps ? GP[c] : (GX[c] ?? c), h) : null)

  let scope = $state('')
  const game = $derived(scope ? app.games.find(g => g.id === scope) : undefined)
  const own = $derived(!!scope && hasOwn(scope))
  const cur = $derived<Layout>(scope ? layoutFor(scope) : globalLayout())
  const list = $derived(changes(cur))
  let ps = $state(false)
  const nm = (c: Ctl) => tr(nameOf(c, ps))
  const games = $derived([...app.games].filter(g => g.installed).sort((a, b) => a.title.localeCompare(b.title)).slice(0, 80))
  const steamId = $derived(game?.source === 'steam' ? game.id.replace(/^steam:/, '') : '')
  const st = $derived(remapState.status)

  async function save(l: Layout) {
    await saveLayout(scope || null, l)
    toast('Saved')
    buzz(0.2, 0.1, 90)
  }

  // ---- listening for the two presses ----
  let stage = $state<0 | 1 | 2>(0)
  let from = $state(-1)
  let hint = $state('')
  let raf = 0
  let armed = false
  let deadline = 0
  let settle = false

  const pressedNow = () => {
    const l: Gamepad[] = getPads()
    ps = l.some(p => /054c|dualsense|dualshock|wireless controller|playstation/i.test(p.id))
    const down: number[] = []
    for (const p of l) for (let i = 0; i < 16; i++) if (p.buttons[i]?.pressed && !down.includes(i)) down.push(i)
    return down
  }
  function begin() {
    if (!getPads().length) { toast('Connect a controller first'); return }
    app.padTest = true
    stage = 1; from = -1; armed = false; settle = false
    deadline = performance.now() + 12000
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(loop)
  }
  function stop(note = '') {
    stage = 0; from = -1
    settle = true
    if (note) toast(note)
  }
  function loop(t: number) {
    const down = pressedNow()
    if (settle) {
      // wait until everything is let go, so the last press is not also a menu press
      if (!down.length) { settle = false; app.padTest = false; return }
    } else if (stage) {
      if (!armed) { if (!down.length) armed = true }
      else if (down.length) {
        if (stage === 1) { from = down[0]; stage = 2; armed = false; deadline = t + 12000 }
        else {
          const to = down[0], f = from
          stage = 0; settle = true
          const l = { ...cur } as Layout
          if (CTL[f] === CTL[to]) delete l[CTL[f]]; else l[CTL[f]] = CTL[to]
          save(l)
        }
      }
      if (stage && t > deadline) stop('Nothing pressed. Cancelled.')
    }
    if (stage || settle) raf = requestAnimationFrame(loop)
  }
  onMount(() => { pressedNow(); api.remapStatus().then(s => (remapState.status = s)).catch(() => {}); return () => { cancelAnimationFrame(raf); app.padTest = false } })
  $effect(() => { backHandlers.remap = () => { if (stage) stop(); else closeOv('remap') }; return () => { delete backHandlers.remap } })

  // ---- layout files: one small .obsydyn-layout file per game and controller ----
  async function exportLayout() {
    try {
      const p = await api.layoutExport(JSON.stringify(cur), game?.title ?? '', ps ? 'playstation' : 'xbox', game?.title || 'My layout')
      if (p) toast('Layout saved')
    } catch (e) { toast(tr(String(e).replace(/^Error: /, ''))) }
  }
  async function importLayout() {
    try {
      const i = await api.layoutImport()
      if (!i) return
      const l = JSON.parse(i.layout) as Layout
      await save(l)
      toast(i.game ? tf('Layout for {0} loaded', i.game) : 'Layout loaded')
    } catch (e) { toast(tr(String(e).replace(/^Error: /, ''))) }
  }
  const undo = (f: Ctl) => { const l = { ...cur }; delete l[f]; save(l) }
  async function reset() {
    if (scope && own) { await removeOwn(scope); toast('This game uses your layout again') }
    else { await saveLayout(scope || null, {}); toast('Back to the default layout') }
    buzz(0.2, 0.1, 90)
  }
  const ownToggle = async (on: boolean) => { if (!scope) return; if (on) await saveLayout(scope, globalLayout()); else await removeOwn(scope) }
  const where = $derived(
    !app.native ? 'Only in the Obsydyn app.'
    : app.platform !== 'windows' ? 'Games are not remapped on this system. Steam Input can do it for Steam games.'
    : !st?.vigem ? 'Needs the free ViGEmBus driver, which Obsydyn never installs by itself. Without it, games see your controller unchanged.'
    : st.active ? (st.hidden ? 'Running now. The real controller is hidden from games.' : 'Running now. Games get a remapped virtual controller.')
    : 'Ready. A remapped virtual controller starts with the game, only for games Obsydyn starts.'
  )
</script>

<div class="rm" data-ov>
  <header>
    <div>
      <div class="h1">Remap buttons</div>
      <div class="sub">{scope ? tf('Only for {0}', game?.title ?? '') : 'For you, in Obsydyn and in your games'}</div>
    </div>
    <div class="who lg-inset quiet"><Icon name="pad" size={22} />{ps ? 'PlayStation names' : 'Xbox names'}</div>
  </header>

  <div class="cols scroll">
    <section>
      <Row label="Applies to" desc="Your layout for everything, or one game with its own" kind="cycle" value={scope} options={pairs([['', 'All games and Obsydyn'], ...games.map(g => [g.id, g.title] as [string, string])])} onchange={v => (scope = String(v))} />
      {#if scope}<Row label="Own layout for this game" desc="Off: the game uses your layout for everything" kind="toggle" on={own} onchange={v => ownToggle(!!v)} />{/if}

      <div class="card lg-inset">
        {#if stage === 0}
          <div class="cap lg-cap">Change a button</div>
          <p>Press the button you want to change on your controller, then the button it should act as.</p>
          <div class="acts">
            <button class="lg-pill pri" data-f data-default onclick={begin}><Icon name="pad" size={24} />Change a button</button>
            <button class="lg-pill" data-f onclick={() => save({ ...cur, ...NINTENDO })}>Nintendo layout</button>
            <button class="lg-pill" data-f onclick={reset}><Icon name="refresh" size={22} />{scope && own ? 'Use my layout' : 'Reset to default'}</button>
            <button class="lg-pill" data-f onclick={exportLayout}><Icon name="external" size={22} />Share layout</button>
            <button class="lg-pill" data-f onclick={importLayout}><Icon name="download" size={22} />Load layout</button>
          </div>
        {:else}
          <div class="cap lg-cap">{stage === 1 ? 'Step 1 of 2' : 'Step 2 of 2'}</div>
          <div class="ask">{stage === 1 ? 'Press the button you want to change' : tf('Now press the button {0} should act as', nm(CTL[from]))}</div>
          <div class="big">
            <span class="bg">{#if stage === 2 && sym(CTL[from])}{@html sym(CTL[from])}{:else if stage === 2}<b>{nm(CTL[from])}</b>{:else}<i class="q">?</i>{/if}</span>
            <Icon name="right" size={44} />
            <span class="bg"><i class="q">?</i></span>
          </div>
          <p>{stage === 2 ? 'Press the same button again to take the change back. ' : ''}Esc stops without changing anything.</p>
          <div class="pulse"></div>
        {/if}
      </div>

      <div class="cap pad lg-cap">Changes</div>
      <div class="chips">
        {#each list as [f, t] (f)}
          <button class="seg lg-pill sm" data-f onclick={() => undo(f)} aria-label={tf('Undo {0} acts as {1}', nm(f), nm(t))}><b>{nm(f)}</b><Icon name="right" size={18} /><b>{nm(t)}</b><i>Undo</i></button>
        {:else}<span class="muted">Nothing changed. Every button does what it says.</span>{/each}
      </div>
      <ControllerFx {scope} {ps} />
    </section>

    <aside class="card lg-inset">
      <Row label="Where this works" desc="Obsydyn, games on this PC and Steam games" kind="toggle" on={showWhere} onchange={v => (showWhere = !!v)} />
      {#if showWhere}
      <div class="w"><b>Obsydyn</b><span>Menus, search and the control center follow the layout, on every controller.</span></div>
      <div class="w"><b>Games on this PC</b><span>{where}</span></div>
      <Row label="Hide the real controller from games" desc={st?.hidhide ? 'Uses HidHide, which is installed, so games only see the remapped one.' : 'Needs HidHide, which is not installed. Without it a game may also see your real controller.'} kind="toggle" on={pbool('remap_hide', false) && !!st?.hidhide} disabled={!st?.hidhide} onchange={v => setP('remap_hide', String(v))} />
      <div class="w"><b>Steam games</b><span>Steam can remap per game with its own Steam Input. Obsydyn does not write Steam's files.</span></div>
      {#if steamId}<Row label="Open Steam Input for this game" kind="button" value="Open" onclick={() => api.openUrl('steam://controllerconfig/' + steamId).catch(e => toast(String(e)))} />{/if}
      {/if}
    </aside>
  </div>

  <div class="foot"><button class="lg-pill pri" data-f onclick={() => closeOv('remap')}><Icon name="check" size={22} />Done</button></div>
</div>

<style>
  .rm { position: absolute; inset: 0; z-index: 95; background: radial-gradient(90% 80% at 32% 45%, #18204a 0%, #0a0d1f 55%, #05060d 100%); display: flex; flex-direction: column; padding: 72px 96px 56px; gap: 26px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.02); } }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 30px; }
  .h1 { font-size: 3.25rem; }
  .sub { color: var(--dim); font-size: 1.125rem; margin-top: 8px; }
  .who { display: flex; align-items: center; gap: 12px; padding: 12px 24px; border-radius: 30px; font-size: 1.0625rem; font-weight: 600; color: var(--dim); margin-top: 6px; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 560px); gap: 40px; align-items: start; overflow-y: auto; padding-bottom: 8px; }
  section { display: flex; flex-direction: column; gap: 14px; min-height: 0; }
  .card { border-radius: 34px; padding: 24px 30px; display: flex; flex-direction: column; gap: 14px; }
  .cap.pad { margin-top: 10px; padding-left: 6px; }
  p { color: var(--dim); font-size: 1.0625rem; line-height: 1.45; margin: 0; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 4px; }
  .acts .lg-pill { height: 60px; padding: 0 30px; font-size: 1.1875rem; }
  .ask { font-size: 1.875rem; font-weight: 720; letter-spacing: -0.01em; }
  .big { display: flex; align-items: center; justify-content: center; gap: 36px; min-height: 120px; color: var(--dim); }
  .bg { min-width: 120px; height: 100px; display: grid; place-items: center; color: var(--ink); }
  .bg :global(svg) { height: 96px; width: auto; }
  .bg b { font-size: 2.5rem; font-weight: 760; }
  .q { font-style: normal; font-size: 3rem; font-weight: 300; color: var(--dim); }
  .pulse { height: 6px; border-radius: 3px; background: linear-gradient(90deg, #8b7bff, #4fb6ff); animation: wait 1.6s ease-in-out infinite; transform-origin: left; }
  @keyframes wait { 0%, 100% { transform: scaleX(0.15); opacity: 0.6; } 50% { transform: scaleX(1); opacity: 1; } }
  .chips { display: flex; flex-wrap: wrap; gap: 10px; min-height: 52px; align-content: flex-start; }
  .seg { gap: 12px; padding: 0 24px; }
  .seg b { font-weight: 700; }
  .seg i { font-style: normal; color: var(--lg-sub); font-size: 0.9375rem; margin-left: 6px; }
  .muted { color: var(--dim); font-size: 1.0625rem; padding: 12px 6px; }
  aside { gap: 6px; }
  .w { display: flex; flex-direction: column; gap: 5px; padding: 10px 6px; }
  .w b { font-size: 1.1875rem; font-weight: 680; }
  .w span { color: var(--dim); font-size: 1.0625rem; line-height: 1.4; }
  aside :global(.srow) { min-height: 78px; padding: 12px 18px; }
  .foot { display: flex; align-items: center; gap: 20px; }
</style>
