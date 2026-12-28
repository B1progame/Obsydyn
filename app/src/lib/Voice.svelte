<script lang="ts">
  import PadBtn from './PadBtn.svelte'
  import HintText from './HintText.svelte'
  // Voice search: say a game's name. Windows listens with the system's offline speech recognizer, held to the
  // titles of your own library, which is far more reliable for names than free dictation. The top match is
  // read back and "yes" (or A) opens it. Nothing is recorded or kept. Linux listens with speech typing (Whisper).
  import { onMount, onDestroy } from 'svelte'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import { app, closeOv, gbool, openGame, playGame, setG, srcLabel, toast } from './state.svelte'
  import { api, type Heard, type VoiceInfo } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'

  type Step = 'off' | 'check' | 'listen' | 'confirm' | 'pick' | 'miss' | 'blocked'
  let step = $state<Step>('check')
  let vi = $state<VoiceInfo | null>(null)
  let heard = $state<Heard | null>(null)
  let free = $state(false)
  let said = $state('')
  let err = $state('')
  let alive = true
  // true exactly while the microphone is open
  let live = $state(false)
  const BARS = 44
  let wave = $state<number[]>(Array(BARS).fill(0.04))

  const titles = $derived(app.games.map(g => g.title))
  const found = $derived((heard?.matches ?? []).map(m => ({ g: app.games[m.index], score: m.score })).filter(x => x.g))
  const top = $derived(found[0]?.g)

  // the live waveform: the microphone's loudness, a few times a second, newest on the right
  let meter: ReturnType<typeof setInterval> | undefined
  function meterOn() {
    meterOff()
    meter = setInterval(async () => {
      const v = await api.voiceLevel().catch(() => 0)
      wave = [...wave.slice(1), Math.min(1, Math.max(0.04, v * 1.6))]
    }, 55)
  }
  function meterOff() { clearInterval(meter); meter = undefined }

  // the microphone stays untouched until the person has switched voice search on
  async function switchOn() { await setG('voice_on', 'true'); step = 'check'; start_() }
  function switchOff() { api.voiceCancel().catch(() => {}); meterOff(); live = false; setG('voice_on', 'false'); close() }
  async function start_() {
    if (!vi?.supported || vi.state !== 'ready') { step = 'blocked'; err = vi?.detail ? tr(vi.detail) : tr('Voice search is not available here.'); return }
    listen()
  }
  async function listen() {
    if (!gbool('voice_on')) { step = 'off'; setTimeout(() => focusFirst(), 80); return }
    step = 'listen'; err = ''; heard = null; said = ''
    wave = Array(BARS).fill(0.04)
    meterOn()
    live = true
    try {
      const h = await api.voiceListen(titles, [], free)
      live = false
      if (!alive || phoneHeard) return
      meterOff()
      heard = h; said = h.text
      if (h.start && start()) return
      if (!h.text) step = 'miss'
      else if (h.matches.length) { step = 'confirm'; confirm() }
      else step = 'miss'
    } catch (e) {
      live = false
      meterOff()
      if (!alive) return
      err = tr(String(e).replace(/^Error: /, '')); step = 'blocked'
    }
    setTimeout(() => focusFirst(), 80)
  }

  // what the phone's microphone heard (its browser recognised it); the listening here stops
  let phoneHeard = false
  async function fromPhone(text: string) {
    phoneHeard = true
    meterOff(); api.voiceCancel().catch(() => {}); live = false
    try {
      const h = await api.voiceMatch(text, titles)
      if (!alive) return
      heard = h; said = h.text
      if (h.start && start()) return
      step = h.matches.length ? 'confirm' : 'miss'
    } catch { step = 'miss' }
    setTimeout(() => focusFirst(), 80)
  }
  onMount(() => {
    const h = (e: Event) => fromPhone(String((e as CustomEvent).detail ?? ''))
    window.addEventListener('obs-phone-voice', h)
    return () => window.removeEventListener('obs-phone-voice', h)
  })

  // after a match: say "yes" to open it, "no" to see the other matches
  async function confirm() {
    if (!gbool('voice_on')) return
    meterOn()
    live = true
    try {
      const h = await api.voiceListen([], ['yes', 'yeah', 'yep', 'open it', 'open', 'play it', 'no', 'nope', 'cancel', 'back'])
      live = false
      if (!alive || step !== 'confirm') return
      meterOff()
      const w = h.text.toLowerCase()
      if (/^(yes|yeah|yep|open it|open|play it)$/.test(w)) open(top)
      else if (/^(no|nope|cancel|back)$/.test(w)) step = 'pick'
    } catch { live = false; meterOff() }
  }

  // "play X" in one sentence: the clear match starts, the usual way (PINs and family rules still apply)
  function start() {
    const g = found[0]?.g
    if (!g?.installed) return false
    api.voiceCancel().catch(() => {})
    closeOv('voice'); closeOv('find')
    app.tab = 'home'; playGame(g)
    return true
  }

  function open(g: typeof top) {
    if (!g) return
    api.voiceCancel().catch(() => {})
    closeOv('voice'); closeOv('find')
    openGame(g); app.tab = 'home'
  }
  function search() { app.findText = said; close() }
  function close() { alive = false; meterOff(); api.voiceCancel().catch(() => {}); closeOv('voice') }

  onMount(async () => {
    vi = await api.voiceInfo().catch(() => null)
    if (phoneHeard) return
    if (vi?.supported && !gbool('voice_on')) { step = 'off'; setTimeout(() => focusFirst(), 80); return }
    start_()
  })
  onDestroy(() => { alive = false; meterOff(); api.voiceCancel().catch(() => {}) })
  $effect(() => { backHandlers.voice = close; return () => { delete backHandlers.voice } })
  // saying yes while it listens is also a press of A on the top match
  const pct = (s: number) => Math.round(s * 100)
</script>

<div class="vc lg-scrim">
  <div class="card lg" data-ov>
    <div class="state" class:live role="status"><i></i>{live ? tr('Microphone on') : tr('Microphone off')}</div>
    <div class="orb lg-orb" class:live>
      <Icon name="mic" size={46} />
    </div>
    <div class="wave" aria-hidden="true">{#each wave as v}<i style:height="{Math.round(6 + v * 110)}px" class:hot={live}></i>{/each}</div>

    {#if step === 'off'}
      <div class="say">{tr('Voice search is off')}</div>
      <div class="muted why">{tr('Switched on, the microphone listens only while this card is open. Game names are recognised on this PC, nothing is recorded or kept.')}</div>
      <div class="acts"><button class="lg-pill pri" data-f data-default onclick={switchOn}>{tr('Switch on')}</button><button class="lg-pill" data-f onclick={close}>{tr('Cancel')}</button></div>
    {:else if step === 'check'}
      <div class="say">{tr('Getting ready...')}</div>
    {:else if step === 'listen'}
      <div class="say">{free ? tr('Say what you are looking for') : tr('Say the name of a game')}</div>
      <div class="muted">{free ? tr('Any words work. Windows needs Online speech recognition for this.') : tr('For example: play Hollow Skies')}</div>
      <div class="acts"><button class="lg-pill" data-f data-default onclick={close}>{tr('Cancel')}</button><button class="lg-pill quiet" data-f onclick={switchOff}>{tr('Switch voice search off')}</button></div>
    {:else if step === 'confirm' && top}
      <div class="heard">{tr('I heard')} "{said}"</div>
      <button class="best lg-inset" data-f data-default onclick={() => open(top)}>
        <span class="th"><Art g={top} /></span>
        <span class="tt">{top.title}<small>{srcLabel(top.source)} · {pct(found[0].score)}%</small></span>
        <span class="go">{tr('Open')}</span>
      </button>
      <div class="muted"><HintText text='Say "yes", or press [a], to open it. Say "no" for the other matches.' /></div>
      {#if found.length > 1}<div class="acts"><button class="lg-pill sm" data-f onclick={() => { step = 'pick'; setTimeout(() => focusFirst(), 60) }}>{tr('Other matches')}</button><button class="lg-pill sm" data-f onclick={listen}>{tr('Try again')}</button></div>
      {:else}<div class="acts"><button class="lg-pill sm" data-f onclick={listen}>{tr('Try again')}</button></div>{/if}
    {:else if step === 'pick'}
      <div class="heard">{tr('I heard')} "{said}"</div>
      <div class="picks">
        {#each found as f (f.g.id)}
          <button class="best lg-inset" data-f data-default={f === found[0] ? '' : undefined} onclick={() => open(f.g)}>
            <span class="th"><Art g={f.g} /></span>
            <span class="tt">{f.g.title}<small>{srcLabel(f.g.source)} · {pct(f.score)}%</small></span>
            <span class="go">{tr('Open')}</span>
          </button>
        {/each}
      </div>
      <div class="acts"><button class="lg-pill sm" data-f onclick={listen}>{tr('Try again')}</button></div>
    {:else if step === 'miss'}
      <div class="say">{said ? tr('No game matches that') : tr('I did not hear anything')}</div>
      {#if said}<div class="heard">{tr('I heard')} "{said}"</div>{/if}
      <div class="acts">
        <button class="lg-pill pri" data-f data-default onclick={listen}>{tr('Try again')}</button>
        {#if said}<button class="lg-pill" data-f onclick={search}>{tr('Search for it')}</button>{/if}
        <!-- Linux listens with Whisper, which hears any words already -->
        {#if app.platform !== 'linux'}<button class="lg-pill" data-f onclick={() => { free = !free; listen() }}>{free ? tr('Say a game name') : tr('Any words')}</button>{/if}
      </div>
    {:else if step === 'blocked'}
      <div class="say">{tr('Voice search cannot listen')}</div>
      <div class="muted why">{err}</div>
      <div class="acts">
        {#if vi?.state === 'mic_denied' || vi?.state === 'no_mic'}<button class="lg-pill pri" data-f data-default onclick={() => api.openOs('microphone').catch(e => toast(String(e)))}>{tr('Open microphone settings')}</button>{/if}
        {#if !vi || vi.state === 'ready'}<button class="lg-pill pri" data-f data-default onclick={() => { free = false; listen() }}>{tr('Try again')}</button>{/if}
        <button class="lg-pill" data-f data-default={vi && vi.state !== 'ready' && vi.state !== 'mic_denied' && vi.state !== 'no_mic' ? '' : undefined} onclick={close}>{tr('Close')}</button>
      </div>
    {/if}
    {#if step === 'listen' || step === 'confirm' || step === 'pick'}
      <div class="keys">{#if step !== 'listen'}<span><i><PadBtn k="a" size={24} /></i>{tr('Open')}</span>{/if}<span><i><PadBtn k="b" size={24} /></i>{tr(step === 'listen' ? 'Cancel' : 'Close')}</span></div>
    {/if}
  </div>
</div>

<style>
  .vc { z-index: 68; }
  @keyframes fade { from { opacity: 0; } }
  .keys { display: flex; gap: 40px; justify-content: center; margin-top: 6px; color: var(--dim); font-size: 1.1875rem; font-weight: 600; }
  .keys span { display: inline-flex; align-items: center; gap: 14px; }
  .keys i { display: inline-flex; }
  .card { width: 1000px; display: flex; flex-direction: column; align-items: center; gap: 22px; text-align: center; padding: 56px 60px 52px; border-radius: 56px; }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  .orb { --s: 132px; }
  .state { display: inline-flex; align-items: center; gap: 10px; padding: 8px 20px; border-radius: 999px; background: rgba(255, 255, 255, 0.07); color: var(--dim); font-size: 1.0625rem; font-weight: 650; }
  .state i { width: 10px; height: 10px; border-radius: 50%; background: rgba(255, 255, 255, 0.3); }
  .state.live { color: #fff; }
  .state.live i { background: #ff5a5f; }
  .orb.live { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ac) 50%, transparent), 0 0 80px color-mix(in srgb, var(--ac) 40%, transparent); animation: breathe 1.7s ease-out infinite; }
  @keyframes breathe { 100% { box-shadow: 0 0 0 44px transparent, 0 0 80px color-mix(in srgb, var(--ac) 40%, transparent); } }
  .wave { height: 124px; width: 100%; display: flex; align-items: center; justify-content: center; gap: 7px; }
  .wave i { width: 9px; border-radius: 5px; background: rgba(255, 255, 255, 0.2); transition: height 0.07s linear; }
  .wave i.hot { background: linear-gradient(180deg, #fff, color-mix(in srgb, var(--ac) 70%, #fff)); }
  .say { font-size: 2.25rem; font-weight: 760; letter-spacing: -0.01em; }
  .heard { font-size: 1.5rem; color: var(--dim); }
  .muted { font-size: 1.1875rem; }
  .why { max-width: 760px; line-height: 1.5; font-size: 1.25rem; }
  .acts { display: flex; gap: 14px; margin-top: 8px; flex-wrap: wrap; justify-content: center; }
  .picks { display: flex; flex-direction: column; gap: 10px; width: 100%; max-height: 380px; overflow: hidden; }
  .best { display: flex; align-items: center; gap: 22px; width: 100%; padding: 12px 28px 12px 12px; border-radius: 38px; }
  .th { position: relative; width: 84px; height: 84px; border-radius: 20px; overflow: hidden; flex: none; }
  .tt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.625rem; font-weight: 700; min-width: 0; }
  .tt small { font-size: 1.0625rem; font-weight: 550; color: var(--lg-sub); }
  .go { font-size: 1.25rem; font-weight: 700; padding: 10px 26px; border-radius: 999px; background: linear-gradient(180deg, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0.07)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45); }
  .best:focus .go { background: #0a0c14; color: #fff; }
</style>
