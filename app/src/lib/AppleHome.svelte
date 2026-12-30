<script lang="ts">
  // Apple Home: a floating window, opened from Settings. Obsydyn shows up in the Home app as a bridge with one switch per chosen game,
  // so Siri, scenes and automations can start a game. The window turns it on, shows the setup code only when asked, and lists who is paired.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import { app, toast, closeOv } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type HkState, type HkPairing } from './api'
  import { onDestroy, onMount } from 'svelte'
  import { backHandlers, focusFirst } from './nav'

  let st = $state<HkState | null>(null)
  let view = $state<'main' | 'games'>('main')
  let code = $state<HkPairing | null>(null)
  let showCode = $state(false)
  let armed = $state('')
  let askName = $state(false)
  let askFind = $state(false)
  let q = $state('')
  let busy = false
  let armTimer: ReturnType<typeof setTimeout> | undefined

  // every request gets a number; an answer that is older than the latest change is dropped
  let seq = 0
  async function load() {
    if (busy) return
    const n = ++seq
    try { const s = await api.homekitState(); if (n === seq) st = s } catch { /* the next refresh tries again */ }
  }
  // run one change; the answer is the new state. true when it worked
  async function act(f: () => Promise<HkState>): Promise<boolean> {
    busy = true
    seq++
    try { st = await f(); return true } catch (e) { toast(String(e)); return false } finally { busy = false; seq++ }
  }
  load()
  // the status, the paired devices and the number of switches change by themselves; only while the window is open
  const timer = setInterval(load, 3000)
  onDestroy(() => { clearInterval(timer); clearTimeout(armTimer) })

  function arm(k: string) { armed = k; clearTimeout(armTimer); armTimer = setTimeout(() => (armed = ''), 5000) }
  const disarm = () => { armed = ''; clearTimeout(armTimer) }

  const ERR: Record<string, string> = {
    port_denied: 'The system does not let Obsydyn open its port. Check the firewall and any security software, and allow Obsydyn on private networks.',
    port_busy: 'The port is taken by another program. Close it, or restart Obsydyn.',
    port_failed: 'Obsydyn could not open its port.',
    mdns: 'Obsydyn cannot announce itself on the network. Check the network connection.',
    accept: 'The connection to the Home app stopped working. Obsydyn tries again.',
    data_dir: 'Obsydyn cannot read or save its pairing data.',
    keys: 'The keys of the bridge could not be made or read.',
  }
  const statusText = $derived(!st ? tr('Loading…') : !st.enabled ? tr('Off') : st.status === 'running' ? tr('Running. Ready for the Home app.') : st.status === 'error' ? tr(ERR[st.error] ?? 'Something went wrong. Obsydyn tries again.') : tr('Starting…'))

  // one line on how far a phone got: what to look at when the Home app says no
  const reachText = $derived.by(() => {
    if (!st || st.status !== 'running') return ''
    if (st.reach === 'signed_in') return tr('A paired device is connected to Obsydyn.')
    if (st.paired) return tr('Paired. No device has signed in since the bridge started.')
    if (st.reach === 'wrong_code') return tr('A device used a wrong setup code.')
    if (st.reach === 'pairing') return tr('A device started pairing and has not finished.')
    if (st.reach === 'connected') return tr('A device reached Obsydyn but has not started pairing.')
    return tr('No device has reached Obsydyn yet.')
  })

  async function turnOn() {
    if (!st) return
    if (!st.consent && armed !== 'on') { arm('on'); return }
    disarm()
    await act(() => api.homekitSetEnabled(true, true))
  }
  async function turnOff() {
    showCode = false; code = null; disarm()
    await act(() => api.homekitSetEnabled(false, false))
  }
  async function toggleCode() {
    if (showCode) { showCode = false; code = null; return }
    try { code = await api.homekitPairing(); showCode = true } catch (e) { toast(String(e)) }
  }
  const flag = (key: string, on: boolean) => act(() => api.homekitSet(key, String(on)))

  async function removeOne(id: string) {
    if (armed !== 'u:' + id) { arm('u:' + id); return }
    disarm()
    if (await act(() => api.homekitUnpair(id))) toast('Device removed')
  }
  async function resetAll() {
    if (armed !== 'reset') { arm('reset'); return }
    disarm()
    if (await act(() => api.homekitUnpair(null))) toast('Pairing reset. The same code can be used again.')
  }
  async function newCode() {
    if (armed !== 'new') { arm('new'); return }
    disarm()
    if (!(await act(() => api.homekitRegenerate()))) return
    if (showCode) { try { code = await api.homekitPairing() } catch {} }
    toast('New code. The Home app sees a new bridge.')
  }

  // games: every installed game, by title
  const lib = $derived(app.all.filter(g => g.installed).slice().sort((a, b) => a.title.localeCompare(b.title)))
  const sel = $derived(new Set(st?.selected ?? []))
  const chosen = $derived(lib.filter(g => sel.has(g.id)).length)
  const listed = $derived(q.trim() ? lib.filter(g => g.title.toLowerCase().includes(q.trim().toLowerCase())) : lib)
  const full = $derived(!!st && (st.truncated || chosen + (st.launcher ? 1 : 0) >= st.limit))
  async function pick(id: string, on: boolean) {
    if (!st) return
    const rest = st.selected.filter(i => i !== id)
    const next = on ? [...rest, id] : rest
    st = { ...st, selected: next }
    await act(() => api.homekitSetGames(next))
  }
  async function pickMany(ids: string[], on: boolean) {
    if (!st) return
    const rest = st.selected.filter(i => !ids.includes(i))
    const next = on ? [...rest, ...ids] : rest
    st = { ...st, selected: next }
    await act(() => api.homekitSetGames(next))
  }
  function go(v: 'main' | 'games') { view = v; disarm(); setTimeout(() => focusFirst('.pane [data-f]'), 60) }

  const close = () => closeOv('applehome')
  const back = () => { if (view === 'games') go('main'); else close() }
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.applehome = () => back(); return () => { delete backHandlers.applehome } })
  const short = (id: string) => id.slice(0, 8).toUpperCase()
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ah lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="home" size={40} /></div>
      <div class="head">
        <div class="lg-cap">{view === 'games' ? tr('Apple Home') : tr('Settings')}</div>
        <div class="title">{view === 'games' ? tr('Games in the Home app') : tr('Apple Home')}</div>
        <div class="sub" class:bad={st?.enabled && st.status === 'error'}>{view === 'games' ? tf('{0} of {1} chosen', chosen, lib.length) : statusText}</div>
      </div>
    </header>
    <section class="pane">
      {#if !st}
        <div class="muted">{tr('Loading…')}</div>
      {:else if view === 'games'}
        <Row label="Search" desc={q || 'Type part of a name'} kind="button" onclick={() => (askFind = true)} />
        <div class="pills">
          <button class="lg-pill" data-f onclick={() => pickMany(listed.map(g => g.id), true)}><Icon name="check" size={22} />{tr('All')}</button>
          <button class="lg-pill" data-f onclick={() => pickMany(listed.map(g => g.id), false)}><Icon name="x" size={22} />{tr('None')}</button>
          {#if q}<button class="lg-pill" data-f onclick={() => (q = '')}><Icon name="search" size={22} />{tr('Clear search')}</button>{/if}
        </div>
        {#if full}<div class="note">{tf('Apple Home allows {0} switches in one bridge. The games after that are left out.', st.limit)}</div>{/if}
        {#each listed as g (g.id)}
          <Row label={g.title} kind="toggle" on={sel.has(g.id)} onchange={v => pick(g.id, !!v)} />
        {:else}
          <div class="muted">{lib.length ? tr('No game matches.') : tr('No installed games yet.')}</div>
        {/each}
      {:else if !st.enabled}
        <div class="lead">{tr('Start your games from the Home app, with Siri, a scene or an automation. Obsydyn shows up in Apple Home as a bridge with one switch per game you choose.')}</div>
        {#if !st.consent}
          <div class="consent lg-inset quiet">
            <b>{tr('Before you turn it on')}</b>
            <ul>
              <li>{tr('Devices on your home network can find Obsydyn.')}</li>
              <li>{tr('Whoever has the setup code can pair with it and start the games you chose.')}</li>
              <li>{tr('Obsydyn itself sends nothing to the internet.')}</li>
            </ul>
          </div>
        {/if}
        <div class="go"><button class="lg-pill pri" data-f data-default onclick={turnOn}><Icon name={armed === 'on' ? 'check' : 'power'} size={26} />{tr(armed === 'on' ? 'Confirm' : 'Turn on')}</button><span class="gd">{tr(!st.consent && armed === 'on' ? 'Press again to agree and turn it on.' : 'Apple Home stays off until you turn it on.')}</span></div>
      {:else}
        <Row label="Apple Home" desc="Obsydyn is a bridge in the Home app while this is on." kind="toggle" on={st.enabled} onchange={() => turnOff()} />

        {#if reachText}<div class="muted" role="status">{reachText}</div>{/if}
        {#if st.firewall?.length}
          <div class="fw lg-inset quiet">
            <div>{tr('The firewall of this PC probably blocks the Home app. If your phone cannot find or add Obsydyn, run this in a terminal:')}</div>
            <code>{st.firewall.join('\n')}</code>
          </div>
        {/if}

        <div class="sec">{tr('Pairing')}</div>
        <Row label="Show the code" desc={showCode ? 'Anyone who sees it can pair. Hide it when you are done.' : 'The code is only shown when you ask for it.'} kind="button" value={showCode ? 'Hide' : 'Show'} onclick={toggleCode} />
        {#if showCode && code}
          <div class="pair lg-inset quiet">
            <div class="qr">{@html code.qr}</div>
            <div class="steps">
              <div class="manual"><small>{tr('Setup code')}</small><span class="digits">{code.code}</span></div>
              <ol>
                <li>{tr('Open the Home app on your iPhone or iPad.')}</li>
                <li>{tr('Tap Add accessory and scan the code, or choose More options and type the number.')}</li>
                <li>{tr('Accept the notice that the accessory is not certified.')}</li>
              </ol>
            </div>
          </div>
          {#if !st.paired && !st.firewall?.length}<div class="hint">{tr('If the Home app does not find Obsydyn, allow Obsydyn on private networks in the firewall, and check that both are on the same network.')}</div>{/if}
        {/if}
        <Row label="Bridge name" desc="The name in the Home app" kind="button" value={st.name} onclick={() => (askName = true)} />

        <div class="sec">{tr('Games')}</div>
        <Row label="Games in the Home app" desc={st.enabled && st.exposed ? tf('Switches in the Home app: {0}', st.exposed) : 'Every game you choose becomes a switch.'} kind="button" value={tf('{0} of {1} chosen', chosen, lib.length)} onclick={() => go('games')} />
        <Row label="Show new games automatically" desc="Games you install later appear in the Home app by themselves." kind="toggle" on={st.auto_new} onchange={v => flag('auto_new', !!v)} />
        <Row label="Show the Obsydyn switch" desc="One more switch that opens Obsydyn on the PC." kind="toggle" on={st.launcher} onchange={v => flag('launcher', !!v)} />
        <Row label="Show which game is running" desc="A game's switch is on while the game runs." kind="toggle" on={st.report_running} onchange={v => flag('report_running', !!v)} />
        <Row label="Turning a switch off closes the game" desc="Obsydyn asks the game to close normally, like closing its window. Unsaved progress is not guaranteed." kind="toggle" on={st.off_closes} onchange={v => flag('off_closes', !!v)} />

        <div class="sec">{tr('Paired devices')}</div>
        {#each st.controllers as c, i (c.id)}
          <Row label={tf('Device {0}', i + 1)} desc={short(c.id) + (c.admin ? ' · ' + tr('Can manage the bridge') : '')} kind="button" danger={armed === 'u:' + c.id} value={armed === 'u:' + c.id ? 'Confirm' : 'Remove'} onclick={() => removeOne(c.id)} />
        {:else}
          <div class="muted">{tr('No device is paired yet.')}</div>
        {/each}
        {#if st.paired}<Row label="Reset pairing" desc="Removes every device. The same code can pair again." kind="button" danger={armed === 'reset'} value={armed === 'reset' ? 'Confirm' : 'Reset'} onclick={resetAll} />{/if}
        <Row label="New code" desc="New keys and a new code. The Home app sees a new bridge, and you pair again." kind="button" danger={armed === 'new'} value={armed === 'new' ? 'Confirm' : 'New code'} onclick={newCode} />
      {/if}
    </section>
    <div class="foot"><button class="back lg-pill quiet" data-f data-default onclick={back}><Icon name="left" size={20} />{tr('Back')}</button></div>
  </div>
</div>
{#if askName && st}<AskText title={tr('Bridge name')} desc={tr('The name in the Home app. A new name shows after a moment.')} value={st.name} onsave={v => v && act(() => api.homekitSet('name', v))} onclose={() => (askName = false)} />{/if}
{#if askFind}<AskText title={tr('Search games')} value={q} saveLabel={tr('Search')} onsave={v => (q = v)} onclose={() => (askFind = false)} />{/if}

<style>
  .go { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; padding: 8px 6px 0; }
  .gd { flex: 1; min-width: 260px; font-size: 1.125rem; line-height: 1.45; color: var(--dim); }
  .ah { z-index: 64; }
  .panel { width: 1180px; max-width: calc(1920px - 80px); height: 880px; max-height: calc(1080px - 80px); display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  header { display: flex; align-items: center; gap: 30px; padding: 36px 52px 26px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 88px; border-radius: 28px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 6px 16px -6px rgba(0, 0, 0, 0.5), 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.5rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.1; margin-top: 6px; }
  .sub { font-size: 1.125rem; color: var(--dim); margin-top: 8px; }
  .sub.bad { color: #ffb25b; }
  .pane { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 10px; padding: 24px 66px 24px; }
  .pane::-webkit-scrollbar { display: none; }
  .pane > :global(*) { flex-shrink: 0; }
  .lead { font-size: 1.1875rem; line-height: 1.45; color: var(--dim); max-width: 860px; padding: 4px 8px 8px; }
  .sec { font-size: 0.9375rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); padding: 18px 8px 2px; }
  .muted { font-size: 1.125rem; color: var(--dim); padding: 6px 8px; }
  .note { font-size: 1.0625rem; color: #ffb25b; padding: 4px 8px; line-height: 1.4; }
  .pills { display: flex; gap: 12px; padding: 2px 4px 6px; }
  .pills .lg-pill { display: inline-flex; align-items: center; gap: 10px; height: 48px; padding: 0 22px; font-size: 1.0625rem; font-weight: 620; cursor: pointer; }
  .hint { font-size: 1.0625rem; line-height: 1.4; color: var(--dim); padding: 2px 8px 6px; max-width: 900px; }
  .fw { padding: 18px 28px; border-radius: 26px; display: flex; flex-direction: column; gap: 12px; font-size: 1.0625rem; line-height: 1.4; color: var(--dim); }
  .fw code { white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; font-size: 1rem; line-height: 1.6; color: var(--ink, #fff); }
  .consent { padding: 22px 28px; border-radius: 26px; display: flex; flex-direction: column; gap: 10px; }
  .consent b { font-size: 1.1875rem; font-weight: 680; }
  .consent ul { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; font-size: 1.0625rem; line-height: 1.4; color: var(--dim); }
  .pair { display: flex; align-items: center; gap: 40px; padding: 28px 36px; border-radius: 30px; }
  .qr { width: 260px; height: 260px; flex: none; padding: 16px; box-sizing: border-box; background: #fff; border-radius: 26px; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .steps { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
  .manual { display: flex; flex-direction: column; gap: 4px; }
  .manual small { font-size: 1rem; color: var(--dim); }
  .digits { font-size: 3rem; font-weight: 720; letter-spacing: 0.08em; font-variant-numeric: tabular-nums; line-height: 1.1; }
  ol { margin: 0; padding-left: 24px; display: flex; flex-direction: column; gap: 8px; font-size: 1.0625rem; line-height: 1.4; color: var(--dim); }
  .foot { display: flex; padding: 16px 52px 34px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .foot .back { display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px; color: var(--dim); font-size: 1rem; font-weight: 600; cursor: pointer; }
  .foot .back:hover:not(:focus) { color: var(--ink, #fff); }
  .foot .back:focus { color: #0a0c14; }
</style>
