<script lang="ts">
  // Speech typing on the on-screen keyboard: speak, and the words go into the field. Whisper turns speech into
  // text on this PC (dictate.rs). This takes the keys' place while it asks, fetches, listens or writes.
  // While it listens any press stops and uses what was said; [b] throws it away.
  import { onDestroy, tick } from 'svelte'
  import Icon from './Icon.svelte'
  import HintText from './HintText.svelte'
  import { api } from './api'
  import { app, topOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { tr, tf } from './lang.svelte'
  import { tl, bytes, loadTools, startTools, phaseText } from './toolsui.svelte'

  let { value = $bindable(''), open = $bindable(false), max = 40 }: { value?: string; open?: boolean; max?: number } = $props()

  type Step = '' | 'ask' | 'fetch' | 'listen' | 'write' | 'error'
  let step = $state<Step>('')
  let size = $state(0)
  let better = $state(0)
  let level = $state(0)
  let err = $state('')
  let box = $state<HTMLElement>()
  let run = 0 // an answer that comes after [b] is dropped
  let closed = 0 // when it was last closed
  let meter: ReturnType<typeof setInterval> | undefined

  // [b] belongs to this while it is open, whatever screen the keyboard is on
  let back: { key: string; old?: () => void } | null = null
  function takeBack() {
    if (back) return
    const key = backHandlers.asktext ? 'asktext' : (topOv() ?? '_page')
    back = { key, old: backHandlers[key] }
    backHandlers[key] = dismiss
  }
  function giveBack() {
    if (!back) return
    if (backHandlers[back.key] === dismiss) { if (back.old) backHandlers[back.key] = back.old; else delete backHandlers[back.key] }
    back = null
  }

  async function show(s: Step) {
    step = s; open = true; takeBack()
    await tick()
    box?.querySelector<HTMLElement>('[data-first]')?.focus()
  }
  async function close() {
    step = ''; open = false; closed = performance.now(); giveBack(); deaf()
    const kb = box?.parentElement
    await tick()
    kb?.querySelector<HTMLElement>('[data-mic]')?.focus()
  }
  function fail(text: string) { deaf(); err = text; show('error') }

  export async function start() {
    // the press that stopped or closed it must not open it again
    if (open || performance.now() - closed < 300) return
    const s = await api.dictateState().catch(() => null)
    if (!s) return
    if (s.ready) return listen()
    size = s.size; better = s.size_better
    const going = () => tl.job.active && tl.job.id.startsWith('whisper')
    // looking at every tool takes seconds: the question does not wait for it
    loadTools(false).then(() => { if (step === 'ask' && going()) show('fetch') })
    show(going() ? 'fetch' : 'ask')
  }

  async function fetch_(id: string) {
    await startTools([id])
    if (tl.job.active) show('fetch')
  }
  // the download is done (the tools say so, with a note); on failure the key asks again next time
  $effect(() => { if (step === 'fetch' && !tl.job.active) close() })

  async function listen() {
    const mine = ++run
    level = 0
    show('listen')
    hear()
    try {
      let said = await api.dictateListen(app.lang)
      if (mine !== run) return
      // a name or a search wants no full stop
      if (max <= 60) said = said.replace(/[.!?]+$/, '')
      if (!said) return fail('I did not hear anything.')
      value = (value && !value.endsWith(' ') ? value + ' ' + said : value + said).slice(0, max)
      close()
    } catch (e) {
      if (mine === run) fail(String(e).replace(/^Error: /, ''))
    }
  }

  // the level for the ring, and any press: mouse, touch, a pad's other buttons (A, X, Y and keys come in by themselves)
  let held = true
  function hear() {
    deaf()
    held = true
    window.addEventListener('pointerdown', press, true)
    meter = setInterval(async () => {
      const down = [...(navigator.getGamepads?.() ?? [])].some(p => p?.buttons.some((b, i) => b.pressed && i > 3))
      if (down && !held) press()
      held = down
      const l = await api.dictateLevel().catch(() => null)
      if (!l) return
      level = l.level
      if (l.writing && step === 'listen') show('write')
    }, 60)
  }
  function deaf() { clearInterval(meter); meter = undefined; window.removeEventListener('pointerdown', press, true) }

  export function press() { if (step === 'listen') api.dictateStop().catch(() => {}) }
  export function key(e: KeyboardEvent) {
    // while asking, keys go their usual way (Enter presses the button); Esc always goes back and throws away
    if (step !== 'listen' || e.key === 'Escape') return
    e.preventDefault(); e.stopPropagation()
    press()
  }

  function dismiss() {
    if (step === 'listen' || step === 'write') { run++; api.dictateCancel().catch(() => {}) }
    close()
  }
  onDestroy(() => { if (step === 'listen' || step === 'write') { run++; api.dictateCancel().catch(() => {}) } deaf(); giveBack() })
</script>

<div class="dt" class:on={step} bind:this={box} role="status">
  {#if step === 'ask'}
    <div class="say">{tf('Speech typing works on this PC only. Download it once, {0}?', bytes(size))}</div>
    <div class="acts">
      <button class="lg-pill pri" data-f data-first onclick={() => fetch_('whisper')}>{tr('Yes')}</button>
      <button class="lg-pill" data-f onclick={close}>{tr('No')}</button>
      <button class="lg-pill quiet" data-f onclick={() => fetch_('whisper-small')}>{tf('Better model, {0}', bytes(better))}</button>
    </div>
    <div class="hint"><HintText text="[a] yes · [b] no" /></div>
  {:else if step === 'fetch'}
    <div class="say">{phaseText(tl.job.phase)}{tl.job.phase === 'download' ? ' ' + Math.round(tl.job.fraction * 100) + '%' : ''}</div>
    <div class="bar"><i style:width="{Math.round(tl.job.fraction * 100)}%"></i></div>
    <div class="acts">
      <button class="lg-pill" data-f data-first onclick={close}>{tr('Keep typing')}</button>
      <button class="lg-pill quiet" data-f onclick={() => { api.toolsCancel().catch(() => {}); close() }}>{tr('Cancel download')}</button>
    </div>
  {:else if step === 'listen'}
    <button class="orb lg-orb" data-f data-first style:--l={level} aria-label={tr('Done')} onclick={press}><Icon name="mic" size={34} /></button>
    <div class="say">{tr('Listening...')}</div>
    <div class="hint"><HintText text="[a] done · [b] discard" /></div>
  {:else if step === 'write'}
    <div class="say">{tr('Writing it down...')}</div>
    <div class="hint"><HintText text="[b] discard" /></div>
  {:else if step === 'error'}
    <div class="say">{tr(err)}</div>
    <div class="acts">
      <button class="lg-pill pri" data-f data-first onclick={listen}>{tr('Try again')}</button>
      <button class="lg-pill" data-f onclick={close}>{tr('Close')}</button>
    </div>
  {/if}
</div>

<style>
  .dt { display: none; }
  .dt.on { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; min-width: 640px; min-height: 260px; text-align: center; }
  .say { font-size: 1.375rem; font-weight: 650; max-width: 620px; line-height: 1.45; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; }
  .hint { font-size: 0.9375rem; color: var(--dim); }
  .orb { --s: 92px; box-shadow: 0 0 0 calc(var(--l) * 22px) color-mix(in srgb, var(--ac) 28%, transparent), 0 0 calc(30px + var(--l) * 50px) color-mix(in srgb, var(--ac) 35%, transparent); transition: box-shadow 0.09s linear; margin: 22px 0 8px; }
  .bar { width: 420px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--ac); transition: width 0.2s linear; }
</style>
