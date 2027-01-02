<script lang="ts">
  // Guided setup for Google Home through Home Assistant and the local API: full-screen glass sheet, one step at a
  // time, controller-first. Only drawn neutral icons; the platform names appear as text.
  import Icon from './Icon.svelte'
  import { app, toast, closeOv } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type LocalApi } from './api'
  import { onMount } from 'svelte'
  import { backHandlers, focusFirst } from './nav'

  const ov = 'googlesetup'
  const GOOGLE_GUIDE = 'https://b1progame.github.io/Obsydyn/setup/google-home/'

  let step = $state(0)
  let lapi = $state<LocalApi | null>(null)
  let guideQr = $state('')
  let busy = $state(false)

  const total = 6
  const titles = ['What you need', 'Turn on the home network', 'Copy for Home Assistant', 'Guide on your phone', 'Say it out loud', 'All set']

  async function loadApi() { try { lapi = await api.apiGet() } catch { /* ignore */ } }
  onMount(() => {
    loadApi()
    api.qrFor(GOOGLE_GUIDE).then(s => (guideQr = s)).catch(() => {})
    setTimeout(() => focusFirst('[data-default]'), 80)
  })

  const base = $derived(lapi ? (lapi.url || `http://127.0.0.1:${lapi.port}`) : '')
  const lanOn = $derived(lapi?.mode === 'lan')

  async function turnOnLan() {
    if (busy) return
    busy = true
    try { lapi = await api.apiSet('lan') } catch (e) { toast(String(e)) } finally { busy = false }
  }
  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); toast(done) } catch (e) { toast(String(e)) }
  }
  async function copyHa() {
    if (!lanOn) { toast(tr('Turn on the home network above first.')); return }
    await copy(await api.apiHaConfig(), tr('Copied. Paste it into the Home Assistant configuration and add your token to secrets.yaml.'))
  }

  // Next is only live when the step has what it needs
  const ready = $derived(step === 1 ? lanOn : true)
  const hasPrimary = $derived((step === 1 && !lanOn) || step === 2)
  function go(n: number) { step = Math.max(0, Math.min(total - 1, n)); setTimeout(() => focusFirst('[data-default]'), 60) }
  const close = () => closeOv(ov)
  const back = () => { if (step > 0) go(step - 1); else close() }
  const next = () => { if (step < total - 1) go(step + 1); else close() }
  $effect(() => { backHandlers[ov] = () => back(); return () => { delete backHandlers[ov] } })

  const phrases = $derived([
    tr('Hey Google, turn on Rocket League'),
    tr('Hey Google, start Hades on the PC'),
    tr('Hey Google, turn off the game'),
  ])
</script>

{#snippet mid()}
  <!-- Drawn by us: a house with a speaker, not Google's logo. The code uses error correction level H, so it scans with this square on top. -->
  <span class="mid" aria-hidden="true">
      <svg viewBox="0 0 48 48"><path d="M8 22 24 9l16 13M12 19v19h24V19" /><path d="M19 25h3l4-3v12l-4-3h-3z" /><path d="M29.5 24.5q2 3.5 0 7" /></svg>
  </span>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="hs lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="speaker" size={40} /></div>
      <div class="head">
        <div class="lg-cap">{tr('Google Home')}</div>
        <div class="title">{tr(titles[step])}</div>
      </div>
      <div class="dots" role="progressbar" aria-valuemin="1" aria-valuemax={total} aria-valuenow={step + 1} aria-label={tf('Step {0} of {1}', step + 1, total)}>
        {#each Array(total) as _, i}<span class="dot" class:on={i === step} class:done={i < step}></span>{/each}
      </div>
    </header>

    <section class="pane" aria-live="polite">
        {#if step === 0}
          <div class="hero">
            <div class="art lg-inset quiet"><Icon name="speaker" size={96} sw={1.2} /></div>
            <div class="copy">
              <p class="lead">{tr('Google Home cannot talk to Obsydyn directly. Home Assistant, a free program on your home network, sits in between.')}</p>
              <ul>
                <li>{tr('You need Home Assistant running at home, for example on a Raspberry Pi or a mini PC.')}</li>
                <li>{tr('Obsydyn gives it a ready configuration. Home Assistant then shows your games to Google Home.')}</li>
              </ul>
            </div>
          </div>
        {:else if step === 1}
          <div class="hero">
            <div class="art lg-inset quiet"><Icon name="wifi" size={96} sw={1.2} /></div>
            <div class="copy">
              {#if lanOn}
                <p class="lead ok"><Icon name="check" size={26} /> {tr('On, and reachable from your home network.')}</p>
                <div class="kv lg-inset quiet"><small>{tr('API address')}</small><span>{base}</span></div>
              {:else}
                <p class="lead">{tr('Anyone on it who has the token can start games. Use only on a network you trust.')}</p>
                <button class="lg-pill big" data-f data-default onclick={turnOnLan}><Icon name="wifi" size={24} />{tr('Turn on the home network')}</button>
              {/if}
            </div>
          </div>
        {:else if step === 2}
          <div class="hero">
            <div class="art lg-inset quiet"><Icon name="key" size={96} sw={1.2} /></div>
            <div class="copy">
              <p class="lead">{tr('Copies a ready configuration for Home Assistant. It holds the address of this PC and a place for the token, never the token itself.')}</p>
              <button class="lg-pill big" data-f data-default onclick={copyHa}><Icon name="key" size={24} />{tr('Copy for Home Assistant')}</button>
              {#if lanOn}<button class="lg-pill" data-f onclick={() => lapi && copy(lapi.token, tr('Token copied'))}>{tr('Copy token')}</button>{/if}
              <p class="hint">{tr('Paste it into the Home Assistant configuration and add your token to secrets.yaml.')}</p>
            </div>
          </div>
        {:else if step === 3}
          <div class="pairrow">
            <div class="qrcard small">
              <div class="qrhead"><Icon name="phone" size={28} sw={1.6} /></div>
              <div class="qr">{#if guideQr}{@html guideQr}{@render mid()}{/if}</div>
              <div class="cap">{tr('Scan with your phone')}</div>
            </div>
            <div class="copy">
              <p class="lead">{tr('The guide page walks through Home Assistant and Google Home with pictures. Open it on your phone or next to your computer.')}</p>
              <div class="kv lg-inset quiet"><small>{tr('Guide')}</small><span>b1progame.github.io/Obsydyn/setup/google-home</span></div>
            </div>
          </div>
        {:else if step === 4}
          <div class="voice">
            <p class="lead">{tr('Once Home Assistant shows a game to Google Home, you can say:')}</p>
            {#each phrases as p}
              <div class="say lg-inset"><Icon name="mic" size={26} /><span>{p}</span></div>
            {/each}
            <p class="hint">{tr('The exact words depend on the names you give in Home Assistant.')}</p>
          </div>
        {:else}
          <div class="hero">
            <div class="art lg-inset quiet done"><Icon name="check" size={96} sw={1.4} /></div>
            <div class="copy">
              <p class="lead">{tr('Google Home is set up on the Obsydyn side. The rest happens in Home Assistant.')}</p>
              <p class="hint">{tr('You can turn the home network off again any time in Settings.')}</p>
            </div>
          </div>
        {/if}
    </section>

    <div class="foot">
      <button class="back lg-pill quiet" data-f onclick={back}><Icon name="left" size={20} />{step === 0 ? tr('Close') : tr('Back')}</button>
      <span class="sp"></span>
      <button class="nextb lg-pill" data-f data-default={hasPrimary ? undefined : true} disabled={!ready} onclick={next}>
        {step === total - 1 ? tr('Done') : tr('Next')}<Icon name={step === total - 1 ? 'check' : 'right'} size={20} />
      </button>
    </div>
  </div>
</div>

<style>
  .hs { z-index: 64; }
  .panel { width: 1280px; max-width: calc(1920px - 80px); height: 860px; max-height: calc(1080px - 80px); display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  header { display: flex; align-items: center; gap: 28px; padding: 32px 52px 24px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 80px; border-radius: 26px; }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.375rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.1; margin-top: 4px; }
  .dots { display: flex; gap: 10px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: rgba(255, 255, 255, 0.18); transition: all 0.4s var(--ease); }
  .dot.done { background: rgba(255, 255, 255, 0.5); }
  .dot.on { width: 30px; border-radius: 6px; background: var(--ac); }
  .pane { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; justify-content: center; padding: 24px 66px; }
  .pane::-webkit-scrollbar { display: none; }
  .hero { display: flex; align-items: center; gap: 56px; }
  .art { width: 240px; height: 240px; flex: none; display: grid; place-items: center; border-radius: 56px; color: var(--ink, #fff); }
  .art.done { color: #7be0a0; }
  .copy { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 18px; }
  .lead { font-size: 1.3125rem; line-height: 1.45; color: var(--ink, #fff); margin: 0; max-width: 780px; }
  .lead.ok { display: flex; align-items: center; gap: 12px; color: #7be0a0; font-weight: 650; }
  .hint { font-size: 1.0625rem; line-height: 1.4; color: var(--dim); margin: 0; max-width: 760px; }
  ul { margin: 0; padding-left: 24px; display: flex; flex-direction: column; gap: 10px; font-size: 1.125rem; line-height: 1.4; color: var(--dim); }
  .lg-pill.big { display: inline-flex; align-items: center; gap: 12px; height: 64px; padding: 0 32px; font-size: 1.1875rem; font-weight: 650; cursor: pointer; }
  .pairrow { display: flex; align-items: center; gap: 64px; justify-content: center; }
  .qrcard { flex: none; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 22px 26px 22px; background: #fff; border-radius: 36px; color: #111; box-shadow: 0 30px 70px -20px rgba(0, 0, 0, 0.7); }
  .qrhead { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px; background: #111; color: #fff; }
  .qr { width: 320px; height: 320px; display: grid; place-items: center; }
  .qr { position: relative; }
  .qr > :global(svg) { width: 100%; height: 100%; display: block; }
  .mid { position: absolute; left: 50%; top: 50%; width: 21%; aspect-ratio: 1; transform: translate(-50%, -50%); display: grid; place-items: center; background: #fff; border-radius: 22%; box-shadow: 0 0 0 3px #fff; color: #0a0c14; }
  .mid svg { width: 76%; height: 76%; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
  .qrcard.small .qr { width: 260px; height: 260px; }
  .cap { font-size: 1.0625rem; font-weight: 600; color: #444; }
  @keyframes beat { 50% { opacity: 0.35; transform: scale(0.8); } }
  .kv { display: flex; flex-direction: column; gap: 4px; padding: 16px 24px; border-radius: 22px; max-width: 100%; }
  .kv small { font-size: 0.9375rem; color: var(--dim); }
  .kv span { font-size: 1.25rem; font-weight: 640; word-break: break-all; font-variant-numeric: tabular-nums; }
  .voice { display: flex; flex-direction: column; gap: 16px; max-width: 900px; margin: 0 auto; align-items: flex-start; }
  .say { display: flex; align-items: center; gap: 18px; padding: 20px 30px; border-radius: 26px; font-size: 1.5rem; font-weight: 600; width: 100%; box-sizing: border-box; }
  .foot { display: flex; align-items: center; padding: 16px 52px 34px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .sp { flex: 1; }
  .foot .lg-pill { display: inline-flex; align-items: center; gap: 10px; height: 48px; padding: 0 24px; font-size: 1.0625rem; font-weight: 620; cursor: pointer; }
  .foot .back { color: var(--dim); }
  .foot .back:focus { color: #0a0c14; }
  .foot .nextb:disabled { opacity: 0.4; cursor: default; }
</style>
