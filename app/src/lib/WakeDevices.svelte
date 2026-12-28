<script lang="ts">
  // "What may wake this PC?": every controller, keyboard and mouse with the state Windows or Linux
  // reports. Nothing changes without a press on "Turn on" or "Turn off", which says what happens first.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import PadArt from './PadArt.svelte'
  import WakeBuild from './WakeBuild.svelte'
  import { toast } from './state.svelte'
  import { api } from './api'
  import { getPads } from './padsrc.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { onMount, onDestroy, tick } from 'svelte'
  import { matchPad, matchHid, lastOne, needsCode, type WakeDev } from './wakershape'

  let list = $state<WakeDev[] | null>(null), chosen = $state<string[]>([]), windows = $state(true)
  let failed = $state(''), busy = $state(false), listening = $state(false), report = $state('')
  let ask = $state<{ d: WakeDev; on: boolean; undo: boolean } | 'sleep' | null>(null)
  const key = (d: WakeDev) => d.group + '|' + d.id
  const picked = $derived((list ?? []).filter(d => chosen.includes(key(d))))
  const GROUPS = [['controller', 'Controllers'], ['keyboard', 'Keyboards'], ['mouse', 'Mouse']] as const

  async function load() {
    try { const r = await api.wakersList(); list = r.list; chosen = r.chosen; windows = r.windows; failed = '' }
    catch (e) { list = []; failed = String(e).replace(/^Error: /, '') }
  }
  onMount(load)

  async function choose(k: string, on = !chosen.includes(k)) {
    chosen = on ? [...chosen.filter(x => x !== k), k] : chosen.filter(x => x !== k)
    await api.wakersChoose($state.snapshot(chosen)).catch(e => toast(String(e)))
  }

  const stateText = (d: WakeDev) => d.state === 'armed' ? tr('Can wake this PC') : d.state === 'off' ? tr('Switched off') : d.state === 'bios' ? tr('The BIOS decides') : d.state === 'cannot' ? tr('Cannot wake this PC') : tr('Not known')
  const help = (d: WakeDev) => d.state === 'bios' ? tr('This is built into the PC. Whether it wakes the PC is set in the BIOS.')
    : d.state === 'unknown' ? tr('Two devices of the same model: Windows does not tell them apart here. Unplug one to see.')
    : d.state !== 'cannot' ? '' : d.conn === 'bluetooth' ? tr('No wake-up is offered for this Bluetooth device. A USB cable or a USB receiver usually helps.')
    : tr('No wake-up is offered for this device. Try another USB port, or switch on "Wake on USB" in the BIOS.')
  const connName = (d: WakeDev) => d.conn === 'bluetooth' ? 'Bluetooth' : d.conn === 'adapter' ? tr('Wireless adapter') : d.conn === 'builtin' ? tr('Built in') : 'USB'
  const nameOf = (d: WakeDev) => (['Controller', 'Keyboard', 'Mouse'].includes(d.name) || d.name.endsWith(' controller') ? tr(d.name) : d.name) + (needsCode(d, list ?? []) ? ` (${d.vp})` : '')

  async function confirm() {
    const a = ask; ask = null
    if (!a || busy) return
    if (a === 'sleep') return test()
    busy = true
    try { await api.wakerSet(a.d.id, a.d.group, a.on, a.undo) } catch (e) { toast(tr(String(e).replace(/^Error: /, ''))) }
    await load()
    busy = false
  }
  async function question(v: typeof ask) { ask = v; await tick(); focusFirst('.wkd .ask [data-default]') }

  // ---- press to pick ----
  let timer: ReturnType<typeof setInterval> | undefined, round = 0
  function stop() { round++; clearInterval(timer); listening = false; delete document.body.dataset.noKeys; delete backHandlers._page }
  async function listen() {
    if (listening) return
    const my = ++round
    listening = true; document.body.dataset.noKeys = '1'; backHandlers._page = stop
    ;(document.activeElement as HTMLElement | null)?.blur()
    const got = (found: WakeDev | undefined, twins = 1) => {
      if (my !== round) return
      stop()
      if (!found) { toast(tr('That device is not in the list.')); return }
      choose(key(found), true)
      toast(twins > 1 ? tr('Two of the same model are connected. Check which one is chosen.') : tf('Chosen: {0}', raw(nameOf(found))), 5000)
    }
    // the press that started this has to be let go first
    let free = false
    timer = setInterval(() => {
      const down = getPads().flatMap(p => p.buttons.some((b, i) => b.pressed && i !== 1) ? [p.id] : [])
      if (!down.length) free = true
      else if (free) { const m = matchPad(down[0], list ?? []); got(m[0], m.length) }
    }, 30)
    await new Promise(r => setTimeout(r, 500))
    if (my !== round) return
    const t0 = Date.now()
    const hid = await api.wakerPress().catch(() => null)
    if (hid) return got(matchHid(hid, list ?? []))
    // without raw input (Linux) it returns at once: then only the controller way is left
    if (my === round && Date.now() - t0 >= 1000) { stop(); toast(tr('Nothing was pressed.')) }
  }

  // ---- the test ----
  let watch: ReturnType<typeof setInterval> | undefined
  async function test() {
    let before = Date.now()
    clearInterval(watch)
    watch = setInterval(() => {
      const now = Date.now(), slept = now - before > 20000
      before = now
      if (!slept) return
      clearInterval(watch)
      setTimeout(async () => {
        const woke = await api.wakerLast().catch(() => '')
        await load()
        const back = picked.filter(d => d.present).map(nameOf).join(', ')
        report = [woke || tr('What woke the PC is not reported.'), back ? tf('Connected again: {0}', raw(back)) : tr('None of the chosen devices is connected again yet.')].join('\n')
      }, 6000)
    }, 1000)
    try { await api.power('sleep') } catch (e) { clearInterval(watch); toast(String(e)) }
  }
  onDestroy(() => { stop(); clearInterval(watch) })
</script>

<div class="wkd">
  <p class="q">{tr('What may wake this PC?')}</p>
  {#if picked.length}<WakeBuild devices={picked} />{/if}

  {#if listening}
    <div class="ask lg-inset" role="status">
      <p>{tr('Press a button or key on the device you want. Obsydyn only looks at which device sent it, not which key.')}</p>
      <div class="acts"><button class="lg-pill" data-f onclick={stop}>{tr('Cancel')}</button></div>
    </div>
  {:else if ask}
    <div class="ask lg-inset">
      {#if ask === 'sleep'}
        <p>{tr('The PC goes to sleep now. Wake it with one of the chosen devices.')}</p>
      {:else}
        <p>{ask.undo ? tf('"{0}" goes back to how it was. This needs administrator rights and changes nothing else.', raw(nameOf(ask.d))) : ask.on ? tf('"{0}" may then wake this PC. This needs administrator rights and changes nothing else.', raw(nameOf(ask.d))) : tf('"{0}" may then no longer wake this PC. This needs administrator rights and changes nothing else.', raw(nameOf(ask.d)))}</p>
        {#if !ask.on && !ask.undo && lastOne(ask.d, list ?? [])}<p class="warn">{tr('This is the last device that can wake the PC. After this only the power button wakes it.')}</p>{/if}
      {/if}
      <div class="acts">
        <button class="lg-pill pri" data-f onclick={confirm}>{tr(ask === 'sleep' ? 'Sleep now' : ask.undo ? 'Undo' : ask.on ? 'Turn on' : 'Turn off')}</button>
        <button class="lg-pill" data-f data-default onclick={() => (ask = null)}>{tr('Cancel')}</button>
      </div>
    </div>
  {:else}
    <div class="acts"><button class="lg-pill" data-f data-default disabled={!list?.length} onclick={listen}><Icon name="check" size={22} />{tr('Pick by pressing on the device')}</button></div>
  {/if}

  {#if list === null}<p class="dim">{tr('Looking')}</p>{/if}
  {#if failed}<p class="dim">{tr(failed)}</p>{/if}
  {#each GROUPS as [group, title] (group)}
    {@const here = (list ?? []).filter(d => d.group === group)}
    {#if here.length}
      <div class="sub">{tr(title)}</div>
      {#if group === 'mouse'}<p class="dim">{tr('Windows often lets the mouse wake the PC, so a bumped desk can wake it. It can be turned off here.')}</p>{/if}
      {#each here as d (key(d))}
        {@const on = chosen.includes(key(d))}
        <div class="dev lg-inset" class:on>
          <button class="head plain" data-f role="switch" aria-checked={on} onclick={() => choose(key(d))}>
            <span class="pic">{#if group === 'controller'}<PadArt ps={d.kind !== 'xbox' && d.kind !== 'switch'} b={Array(18).fill(0)} ax={[0, 0, 0, 0]} idle={!d.present} />{:else}<Icon name={group === 'keyboard' ? 'keyboard' : 'mouse'} size={44} sw={1.4} />{/if}</span>
            <span class="tx"><b>{nameOf(d)}</b><small>{connName(d)} · {d.present ? tr('Connected') : tr('Not connected')}</small></span>
            <span class="st" class:ok={d.state === 'armed'}>{stateText(d)}</span>
            <span class="tick">{#if on}<Icon name="check" size={26} />{/if}</span>
          </button>
          {#if on && help(d)}<p class="dim">{help(d)}</p>{/if}
          {#if windows && (d.changed || (on && d.state === 'off') || (d.state === 'armed' && (on || group === 'mouse')))}
            <div class="acts">
              {#if d.state === 'off' && on}<button class="lg-pill sm" data-f disabled={busy} onclick={() => question({ d, on: true, undo: false })}>{tr('Turn on')}</button>{/if}
              {#if d.state === 'armed' && (on || group === 'mouse')}<button class="lg-pill sm" data-f disabled={busy} onclick={() => question({ d, on: false, undo: false })}>{tr('Turn off')}</button>{/if}
              {#if d.changed}<button class="lg-pill sm quiet" data-f disabled={busy} onclick={() => question({ d, on: false, undo: true })}>{tr('Undo')}</button>{/if}
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  {/each}
  {#if list && !list.length && !failed}<p class="dim">{tr('No controller, keyboard or mouse was found.')}</p>{/if}
  {#if list?.some(d => d.conn === 'bluetooth' || d.conn === 'adapter')}<p class="dim">{tr('Bluetooth and wireless adapters wake as a whole: other devices on the same radio may wake the PC too.')}</p>{/if}
  {#if !windows}<p class="dim">{tr('On Linux this needs a system rule. Obsydyn only shows the state.')}</p>
  {:else if list?.some(d => d.state === 'cannot' && d.conn === 'bluetooth')}<Row label="Open Device Manager" desc="Bluetooth adapter, Power Management: whether it may wake the computer" kind="button" value="Open" onclick={() => api.openDevMgr().catch(e => toast(String(e)))} />{/if}
  {#if picked.some(d => d.state === 'armed') && !ask}
    <div class="acts"><button class="lg-pill" data-f onclick={() => question('sleep')}>{tr('Test: sleep now and wake it')}</button></div>
  {/if}
  {#if report}<p class="report">{report}</p>{/if}
</div>

<style>
  .wkd { display: flex; flex-direction: column; gap: 12px; }
  .q { font-size: 1.5rem; font-weight: 700; margin: 0; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin-top: 10px; }
  p { font-size: 1.0625rem; line-height: 1.45; margin: 0; }
  .dim { color: var(--dim); }
  .warn { color: color-mix(in srgb, #ffc46b 85%, #fff); }
  .report { white-space: pre-line; }
  .ask { border-radius: 26px; padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
  .acts { display: flex; flex-wrap: wrap; gap: 12px; }
  .dev { flex: none; border-radius: 26px; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
  .dev.on { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 70%, transparent); }
  .dev > p, .dev > .acts { padding: 0 14px 6px; }
  .head { display: flex; align-items: center; gap: 18px; padding: 10px 14px; border-radius: 20px; text-align: left; width: 100%; color: var(--ink); }
  .head:focus { background: rgba(255, 255, 255, 0.14); }
  .pic { width: 92px; flex: none; display: grid; place-items: center; }
  .pic :global(svg.pad) { width: 92px; height: auto; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .tx b { font-size: 1.1875rem; font-weight: 650; overflow-wrap: anywhere; }
  .tx small { color: var(--dim); font-size: 0.9375rem; }
  .st { font-size: 0.9375rem; color: var(--dim); text-align: right; max-width: 220px; }
  .st.ok { color: color-mix(in srgb, #7be0a4 80%, #fff); }
  .tick { width: 30px; flex: none; }
</style>
