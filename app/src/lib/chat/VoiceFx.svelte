<script lang="ts">
  // The voice effects: one button opens a sheet of round drawn icons, walked with D-pad, mouse or keyboard like
  // everything else. `test`: in the call settings, where nothing is switched on: listening to yourself.
  import { onDestroy } from 'svelte'
  import { tr, tf } from '../lang.svelte'
  import { openOv, closeOv } from '../state.svelte'
  import { backHandlers, focusFirst } from '../nav'
  import PadBtn from '../PadBtn.svelte'
  import { closeMic, openMic } from './web/call/mic.svelte'
  import { noiseSample, noiseWanted } from './web/call/noise/noise'
  import { remote } from './remote.svelte'
  import { keepVoice, pickVoice, voiceChoice, voiceFailed, voiceHere, voiceKept, VOICE_NAMES, VOICES, type Effect } from './voicefxstate.svelte'

  let { small = false, test = false }: { small?: boolean; test?: boolean } = $props()

  const ICONS: Record<string, string> = {
    '': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20c0-3.5 3-5 7-5s7 1.5 7 5',
    deep: 'M6 6l6 5 6-5M6 13l6 5 6-5',
    high: 'M6 11l6-5 6 5M6 18l6-5 6 5',
    giant: 'M3 19l6-12 4 7 2-3 6 8Z',
    robot: 'M6 8h12v11H6ZM12 8V4M9.5 12.5h.01M14.5 12.5h.01M9 16h6M3.5 12v3M20.5 12v3',
    alien: 'M12 3c5 0 8 3 8 7 0 5-5 11-8 11s-8-6-8-11c0-4 3-7 8-7ZM7.5 11l3 2.5M16.5 11l-3 2.5',
    radio: 'M7 8h10v12H7ZM9.5 8V3M10 12h4M10 15.5h4',
    cave: 'M3 20v-6a9 9 0 0 1 18 0v6M7 20v-5a5 5 0 0 1 10 0v5M2 20h20',
    whisper: 'M4 9c2-2 4 2 6 0s4 2 6 0 3 0 4 0M7 15c2-2 3 2 5 0s3 1 5 0',
  }

  let open = $state(false)
  /** in the settings the pick is only for the test */
  let tried = $state<Effect>('')
  const chosen = $derived(test ? tried : voiceChoice())
  const name = (e: Effect) => tr(VOICE_NAMES[e])

  let step = $state<'' | 'recording' | 'failed'>('')
  let urls = $state<{ before: string; after: string } | null>(null)
  let player: HTMLAudioElement | null = null
  function drop() {
    player?.pause()
    player = null
    if (urls) { URL.revokeObjectURL(urls.before); URL.revokeObjectURL(urls.after) }
    urls = null
    step = ''
  }
  function play(url: string) {
    player?.pause()
    player = new Audio(url)
    void player.play().catch(() => {})
  }
  async function record() {
    drop()
    const effect = tried
    step = 'recording'
    try {
      const s = await noiseSample(() => openMic(false), closeMic, { noise: noiseWanted(), effect })
      if (!open || effect !== tried) return
      urls = { before: URL.createObjectURL(s.before), after: URL.createObjectURL(s.after) }
      step = ''
    } catch { step = 'failed' }
  }

  function show() {
    open = true
    openOv('voicefx')
    backHandlers.voicefx = close
    setTimeout(() => focusFirst(), 60)
  }
  function close() {
    open = false
    drop()
    closeOv('voicefx')
  }
  function pick(e: Effect) {
    if (!test) return pickVoice(e)
    drop()
    tried = e
  }
  onDestroy(() => { if (open) close() })

  /** above everything, whatever it was opened from; inside the stage, so it is scaled like the rest */
  function top(node: HTMLElement) {
    ;(document.querySelector('.stage') ?? document.body).appendChild(node)
    return { destroy: () => node.remove() }
  }
</script>

{#if voiceHere()}
  <button class="lg-pill" class:sm={small} class:quiet={test} data-f aria-haspopup="dialog" onclick={show}>
    {test ? tr('Change your voice') : tf('Voice: {0}', VOICE_NAMES[chosen])}
  </button>
{/if}

{#if open}
  <div class="voicefx lg-scrim" use:top>
    <div class="sheet lg" data-ov role="dialog" aria-label={tr('Change your voice')}>
      <div class="lg-title">{tr('Change your voice')}</div>
      {#if test}<p>{tr('Chosen during a call or a party. It all happens on your device, nothing goes to any service. Whoever hears you sees that your voice is changed.')}</p>{/if}
      {#if !test || !remote.on}
        <div class="grid">
          {#each VOICES as e (e)}
            <button class="v" data-f data-default={chosen === e ? true : undefined} data-voice={e || 'normal'} aria-pressed={chosen === e} onclick={() => pick(e)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[e]} /></svg><span data-raw>{name(e)}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if !test}
        {#if voiceFailed()}<p role="status">{tr('Did not work just now: the plain microphone is in use.')}</p>{/if}
        <button class="lg-pill sm quiet" data-f role="switch" aria-checked={voiceKept()} onclick={() => keepVoice(!voiceKept())}>{tr('Keep it for the next call')}: {voiceKept() ? tr('On') : tr('Off')}</button>
      {:else if tried && !remote.on}
        <p>{tr('Best played back with headphones.')}</p>
        <div class="acts">
          <button class="lg-pill sm" data-f disabled={step === 'recording'} onclick={record}>{step === 'recording' ? tr('Speak now…') : tr('Test for 5 seconds')}</button>
          {#if urls}
            <button class="lg-pill sm" data-f onclick={() => play(urls!.before)}>{tr('Play: before')}</button>
            <button class="lg-pill sm" data-f onclick={() => play(urls!.after)}>{tr('Play: what the others hear')}</button>
          {/if}
        </div>
        {#if step === 'failed'}<p role="status">{tr('The recording did not work just now.')}</p>{/if}
      {/if}
      <button class="lg-pill sm" data-f data-default={test && remote.on ? true : undefined} onclick={close}>{tr('Close')}</button>
      <p class="hints"><span><PadBtn k="a" /> {tr('Choose')}</span><span><PadBtn k="b" /> {tr('Close')}</span></p>
    </div>
  </div>
{/if}

<style>
  .voicefx { position: absolute; inset: 0; z-index: 210; display: grid; place-items: center; }
  .sheet { width: 900px; max-height: 1020px; overflow: auto; display: grid; justify-items: center; gap: 16px; padding: 28px; text-align: center; }
  .grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 18px 10px; width: 100%; }
  .v { display: grid; justify-items: center; gap: 8px; padding: 6px; border: 0; background: none; color: var(--dim); font: inherit; font-size: 0.95rem; }
  .v svg { width: 68px; height: 68px; padding: 18px; border-radius: 50%; background: rgba(255, 255, 255, 0.08); fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; color: var(--ink); transition: transform 0.2s var(--ease); }
  .v[aria-pressed='true'] { color: var(--ink); }
  .v[aria-pressed='true'] svg { background: var(--ink); color: #0a0c14; }
  .v:focus { outline: none; box-shadow: none; background: none; transform: none; color: var(--ink); }
  .v:focus svg { box-shadow: 0 0 0 3px var(--ac); transform: scale(1.08); }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  .hints { display: flex; gap: 22px; margin: 0; color: var(--dim); font-size: 0.95rem; }
</style>
