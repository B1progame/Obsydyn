<script lang="ts">
  // Voice search: say a game's name. Windows listens with the system's offline speech recognizer, held to the
  // titles of your own library, which is far more reliable for names than free dictation. The top match is
  // read back and "yes" (or A) opens it. Nothing is recorded or kept.
  import { onMount, onDestroy } from 'svelte'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import { app, closeOv, openGame, srcLabel, toast } from './state.svelte'
  import { api, type Heard, type VoiceInfo } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'

  type Step = 'check' | 'listen' | 'confirm' | 'pick' | 'miss' | 'blocked'
  let step = $state<Step>('check')
  let vi = $state<VoiceInfo | null>(null)
  let heard = $state<Heard | null>(null)
  let free = $state(false)
  let said = $state('')
  let err = $state('')
  let alive = true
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

  async function listen() {
    step = 'listen'; err = ''; heard = null; said = ''
    wave = Array(BARS).fill(0.04)
    meterOn()
    try {
      const h = await api.voiceListen(titles, [], free)
      if (!alive) return
      meterOff()
      heard = h; said = h.text
      if (!h.text) step = 'miss'
      else if (h.matches.length) { step = 'confirm'; confirm() }
      else step = 'miss'
    } catch (e) {
      meterOff()
      if (!alive) return
      err = tr(String(e).replace(/^Error: /, '')); step = 'blocked'
    }
    setTimeout(() => focusFirst(), 80)
  }

  // after a match: say "yes" to open it, "no" to see the other matches
  async function confirm() {
    meterOn()
    try {
      const h = await api.voiceListen([], ['yes', 'yeah', 'yep', 'open it', 'open', 'play it', 'no', 'nope', 'cancel', 'back'])
      if (!alive || step !== 'confirm') return
      meterOff()
      const w = h.text.toLowerCase()
      if (/^(yes|yeah|yep|open it|open|play it)$/.test(w)) open(top)
      else if (/^(no|nope|cancel|back)$/.test(w)) step = 'pick'
    } catch { meterOff() }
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
    if (!vi?.supported || vi.state !== 'ready') { step = 'blocked'; err = vi?.detail ? tr(vi.detail) : tr('Voice search is not available here.'); return }
    listen()
  })
  onDestroy(() => { alive = false; meterOff(); api.voiceCancel().catch(() => {}) })
  $effect(() => { backHandlers.voice = close; return () => { delete backHandlers.voice } })
  // saying yes while it listens is also a press of A on the top match
  const pct = (s: number) => Math.round(s * 100)
</script>

<div class="vc" data-ov>
  <div class="card">
    <div class="orb" class:live={step === 'listen' || step === 'confirm'}>
      <Icon name="mic" size={46} />
    </div>
    <div class="wave" aria-hidden="true">{#each wave as v}<i style:height="{Math.round(6 + v * 110)}px" class:hot={step === 'listen' || step === 'confirm'}></i>{/each}</div>

    {#if step === 'check'}
      <div class="say">{tr('Getting ready...')}</div>
    {:else if step === 'listen'}
      <div class="say">{free ? tr('Say what you are looking for') : tr('Say the name of a game')}</div>
      <div class="muted">{free ? tr('Any words work. Windows needs Online speech recognition for this.') : tr('For example: open Hollow Skies')}</div>
      <div class="acts"><button class="btn" data-f data-default onclick={close}>{tr('Cancel')}</button></div>
    {:else if step === 'confirm' && top}
      <div class="heard">{tr('I heard')} "{said}"</div>
      <button class="best plain" data-f data-default onclick={() => open(top)}>
        <span class="th"><Art g={top} /></span>
        <span class="tt">{top.title}<small>{srcLabel(top.source)} · {pct(found[0].score)}%</small></span>
        <span class="go">{tr('Open')}</span>
      </button>
      <div class="muted">{tr('Say "yes", or press A, to open it. Say "no" for the other matches.')}</div>
      {#if found.length > 1}<div class="acts"><button class="btn sm" data-f onclick={() => { step = 'pick'; setTimeout(() => focusFirst(), 60) }}>{tr('Other matches')}</button><button class="btn sm" data-f onclick={listen}>{tr('Try again')}</button></div>
      {:else}<div class="acts"><button class="btn sm" data-f onclick={listen}>{tr('Try again')}</button></div>{/if}
    {:else if step === 'pick'}
      <div class="heard">{tr('I heard')} "{said}"</div>
      <div class="picks">
        {#each found as f (f.g.id)}
          <button class="best plain" data-f data-default={f === found[0] ? '' : undefined} onclick={() => open(f.g)}>
            <span class="th"><Art g={f.g} /></span>
            <span class="tt">{f.g.title}<small>{srcLabel(f.g.source)} · {pct(f.score)}%</small></span>
            <span class="go">{tr('Open')}</span>
          </button>
        {/each}
      </div>
      <div class="acts"><button class="btn sm" data-f onclick={listen}>{tr('Try again')}</button></div>
    {:else if step === 'miss'}
      <div class="say">{said ? tr('No game matches that') : tr('I did not hear anything')}</div>
      {#if said}<div class="heard">{tr('I heard')} "{said}"</div>{/if}
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={listen}>{tr('Try again')}</button>
        {#if said}<button class="btn" data-f onclick={search}>{tr('Search for it')}</button>{/if}
        <button class="btn" data-f onclick={() => { free = !free; listen() }}>{free ? tr('Say a game name') : tr('Any words')}</button>
      </div>
    {:else if step === 'blocked'}
      <div class="say">{tr('Voice search cannot listen')}</div>
      <div class="muted why">{err}</div>
      <div class="acts">
        {#if vi?.state === 'mic_denied' || vi?.state === 'no_mic'}<button class="btn primary" data-f data-default onclick={() => api.openOs('microphone').catch(e => toast(String(e)))}>{tr('Open microphone settings')}</button>{/if}
        {#if !vi || vi.state === 'ready'}<button class="btn primary" data-f data-default onclick={() => { free = false; listen() }}>{tr('Try again')}</button>{/if}
        <button class="btn" data-f data-default={vi && vi.state !== 'ready' && vi.state !== 'mic_denied' && vi.state !== 'no_mic' ? '' : undefined} onclick={close}>{tr('Close')}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .vc { position: absolute; inset: 0; z-index: 68; display: grid; place-items: center; background: radial-gradient(70% 60% at 50% 45%, rgba(12, 14, 28, 0.62), rgba(3, 4, 8, 0.9)); backdrop-filter: blur(30px); animation: fade 0.35s var(--ease); }
  @keyframes fade { from { opacity: 0; } }
  .card { width: 1000px; display: flex; flex-direction: column; align-items: center; gap: 22px; text-align: center; padding: 56px 60px 52px; border-radius: 52px; background: linear-gradient(180deg, rgba(22, 25, 44, 0.94), rgba(12, 14, 26, 0.96)); border: 1px solid rgba(255, 255, 255, 0.12); box-shadow: 0 60px 140px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08); animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  .orb { width: 132px; height: 132px; border-radius: 50%; display: grid; place-items: center; background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); border: 1px solid rgba(255, 255, 255, 0.16); }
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
  .best { display: flex; align-items: center; gap: 22px; width: 100%; padding: 12px 28px 12px 12px; border-radius: 30px; text-align: left; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); }
  .best:focus { background: linear-gradient(135deg, rgba(255, 255, 255, 0.95), rgba(232, 238, 255, 0.88)); color: #0a0c14; transform: scale(1.02); }
  .best:focus small { color: rgba(10, 12, 20, 0.6); }
  .th { position: relative; width: 84px; height: 84px; border-radius: 20px; overflow: hidden; flex: none; }
  .tt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.625rem; font-weight: 700; min-width: 0; }
  .tt small { font-size: 1.0625rem; font-weight: 550; color: var(--dim); }
  .go { font-size: 1.25rem; font-weight: 700; padding: 10px 24px; border-radius: 22px; background: rgba(255, 255, 255, 0.12); }
  .best:focus .go { background: #0a0c14; color: #fff; }
</style>
