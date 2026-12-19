<script lang="ts">
  // Guided setup for Apple Home and Google Home: full-screen glass sheet, one step at a time, controller-first.
  // Apple: the bridge, a big pairing QR, games, a Siri shortcut. Google: Home Assistant with the local API.
  // Only drawn neutral icons; the platform names appear as text.
  import Icon from './Icon.svelte'
  import { app, toast, closeOv } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type HkState, type HkPairing, type LocalApi } from './api'
  import { onDestroy, onMount, untrack } from 'svelte'
  import { backHandlers, focusFirst } from './nav'

  let { kind }: { kind: 'apple' | 'google' } = $props()
  const apple = untrack(() => kind === 'apple')
  const ov = apple ? 'applesetup' : 'googlesetup'
  const APPLE_GUIDE = 'https://b1progame.github.io/Obsydyn/setup/apple-home/#play-for-a-set-time'
  const GOOGLE_GUIDE = 'https://b1progame.github.io/Obsydyn/setup/google-home/'

  let step = $state(0)
  let st = $state<HkState | null>(null)
  let code = $state<HkPairing | null>(null)
  let lapi = $state<LocalApi | null>(null)
  let guideQr = $state('')
  let armed = $state(false)
  let busy = $state(false)
  let q = $state('')

  const total = 6
  const titles = apple
    ? ['What you get', 'Turn it on', 'Pair with your iPhone', 'Choose games', 'Siri shortcut', 'All set']
    : ['What you need', 'Turn on the home network', 'Copy for Home Assistant', 'Guide on your phone', 'Say it out loud', 'All set']

  async function loadState() { try { st = await api.homekitState() } catch { /* next tick */ } }
  async function loadApi() { try { lapi = await api.apiGet() } catch { /* ignore */ } }
  onMount(() => {
    loadApi()
    if (apple) loadState()
    api.qrFor(apple ? APPLE_GUIDE : GOOGLE_GUIDE).then(s => (guideQr = s)).catch(() => {})
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  const timer = setInterval(() => { if (apple) loadState() }, 2000)
  onDestroy(() => clearInterval(timer))

  // the pairing code shows up as soon as the bridge runs and the page needs it
  $effect(() => { if (apple && step === 2 && st?.enabled && !code) api.homekitPairing().then(c => (code = c)).catch(e => toast(String(e))) })

  const digits = $derived.by(() => {
    const d = (code?.code ?? '').replace(/\D/g, '')
    return d.length === 8 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : (code?.code ?? '')
  })
  const base = $derived(lapi ? (lapi.url || `http://127.0.0.1:${lapi.port}`) : '')
  const lanOn = $derived(lapi?.mode === 'lan')
  const running = $derived(!!st?.enabled && st.status === 'running')
  const paired = $derived(!!st?.paired)

  const lib = $derived(app.all.filter(g => g.installed).slice().sort((a, b) => a.title.localeCompare(b.title)))
  const listed = $derived(q.trim() ? lib.filter(g => g.title.toLowerCase().includes(q.trim().toLowerCase())) : lib)
  const sel = $derived(new Set(st?.selected ?? []))
  const chosen = $derived(lib.filter(g => sel.has(g.id)).length)
  async function pick(id: string, on: boolean) {
    if (!st) return
    const rest = st.selected.filter(i => i !== id)
    const next = on ? [...rest, id] : rest
    st = { ...st, selected: next }
    try { st = await api.homekitSetGames(next) } catch (e) { toast(String(e)) }
  }

  async function turnOnApple() {
    if (busy) return
    if (!st?.consent && !armed) { armed = true; return }
    busy = true
    try { st = await api.homekitSetEnabled(true, true); armed = false } catch (e) { toast(String(e)) } finally { busy = false }
  }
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
  const ready = $derived(
    apple ? (step === 1 ? running : step === 2 ? true : true) : (step === 1 ? lanOn : true)
  )
  const hasPrimary = $derived(apple ? (step === 1 && !running) || step === 3 || step === 4 : (step === 1 && !lanOn) || step === 2)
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
  <!-- Drawn by us: a plain house (Apple Home) or a house with a speaker (Google Home). Not their logos. The code uses error correction level H, so it scans with this square on top. -->
  <span class="mid" aria-hidden="true">
    {#if apple}
      <svg viewBox="0 0 48 48"><path d="M8 22 24 9l16 13M12 19v19h24V19M20 38V27h8v11" /></svg>
    {:else}
      <svg viewBox="0 0 48 48"><path d="M8 22 24 9l16 13M12 19v19h24V19" /><path d="M19 25h3l4-3v12l-4-3h-3z" /><path d="M29.5 24.5q2 3.5 0 7" /></svg>
    {/if}
  </span>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="hs lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name={apple ? 'home' : 'speaker'} size={40} /></div>
      <div class="head">
        <div class="lg-cap">{apple ? tr('Apple Home') : tr('Google Home')}</div>
        <div class="title">{tr(titles[step])}</div>
      </div>
      <div class="dots" role="progressbar" aria-valuemin="1" aria-valuemax={total} aria-valuenow={step + 1} aria-label={tf('Step {0} of {1}', step + 1, total)}>
        {#each Array(total) as _, i}<span class="dot" class:on={i === step} class:done={i < step}></span>{/each}
      </div>
    </header>

    <section class="pane" aria-live="polite">
      {#if apple}
        {#if step === 0}
          <div class="hero">
            <div class="art lg-inset quiet"><Icon name="home" size={96} sw={1.2} /></div>
            <div class="copy">
              <p class="lead">{tr('Start your games from the Home app, with Siri, a scene or an automation. Obsydyn shows up in Apple Home as a bridge with one switch per game you choose.')}</p>
              <ul>
                <li>{tr('You need an iPhone or iPad on the same home network as this PC.')}</li>
                <li>{tr('Setup takes about two minutes.')}</li>
                <li>{tr('Obsydyn itself sends nothing to the internet.')}</li>
              </ul>
            </div>
          </div>
        {:else if step === 1}
          <div class="hero">
            <div class="art lg-inset quiet"><Icon name="power" size={96} sw={1.2} /></div>
            <div class="copy">
              {#if running}
                <p class="lead ok"><Icon name="check" size={26} /> {tr('Running. Ready for the Home app.')}</p>
              {:else}
                {#if !st?.consent}
                  <div class="consent lg-inset quiet">
                    <b>{tr('Before you turn it on')}</b>
                    <ul>
                      <li>{tr('Devices on your home network can find Obsydyn.')}</li>
                      <li>{tr('Whoever has the setup code can pair with it and start the games you chose.')}</li>
                      <li>{tr('Obsydyn itself sends nothing to the internet.')}</li>
                    </ul>
                  </div>
                {/if}
                <button class="lg-pill big" data-f data-default onclick={turnOnApple}>
                  <Icon name="power" size={24} />{armed ? tr('Press again to agree and turn it on.') : tr('Turn on Apple Home')}
                </button>
                {#if st?.enabled && st.status === 'starting'}<p class="hint">{tr('Starting…')}</p>{/if}
                {#if st?.enabled && st.status === 'error'}<p class="hint bad">{tr('Something went wrong. Obsydyn tries again.')}</p>{/if}
              {/if}
            </div>
          </div>
        {:else if step === 2}
          <div class="pairrow">
            <div class="qrcard">
              <div class="qrhead"><Icon name="home" size={30} sw={1.6} /></div>
              <div class="qr">{#if code}{@html code.qr}{@render mid()}{:else}<span class="wait">{tr('Loading…')}</span>{/if}</div>
              <div class="num">{digits}</div>
            </div>
            <div class="copy">
              <ol class="steps">
                <li>{tr('Open the Home app on your iPhone or iPad.')}</li>
                <li>{tr('Tap Add accessory and scan the code, or choose More options and type the number.')}</li>
                <li>{tr('Accept the notice that the accessory is not certified.')}</li>
              </ol>
              <div class="status lg-inset quiet" class:paired>
                <span class="pulse"></span>
                <b>{paired ? tr('Paired') : tr('Waiting for pairing')}</b>
              </div>
              {#if !paired}<p class="hint">{tr('If the Home app does not find Obsydyn, allow Obsydyn on private networks in the firewall, and check that both are on the same network.')}</p>{/if}
            </div>
          </div>
        {:else if step === 3}
          <div class="games">
            <div class="gtop">
              <span class="count">{tf('{0} of {1} chosen', chosen, lib.length)}</span>
              <input class="find lg-inset" data-f placeholder={tr('Search games')} bind:value={q} />
              <button class="lg-pill sm" data-f data-default onclick={async () => { if (!st) return; const ids = listed.map(g => g.id); const next = [...new Set([...st.selected, ...ids])]; st = { ...st, selected: next }; try { st = await api.homekitSetGames(next) } catch (e) { toast(String(e)) } }}>{tr('All')}</button>
              <button class="lg-pill sm" data-f onclick={async () => { if (!st) return; const ids = new Set(listed.map(g => g.id)); const next = st.selected.filter(i => !ids.has(i)); st = { ...st, selected: next }; try { st = await api.homekitSetGames(next) } catch (e) { toast(String(e)) } }}>{tr('None')}</button>
            </div>
            <div class="glist">
              {#each listed as g (g.id)}
                <button class="grow lg-inset" class:on={sel.has(g.id)} data-f onclick={() => pick(g.id, !sel.has(g.id))}>
                  <span class="gname">{g.title}</span>
                  <span class="tick">{#if sel.has(g.id)}<Icon name="check" size={20} />{/if}</span>
                </button>
              {:else}
                <div class="muted">{lib.length ? tr('No game matches.') : tr('No installed games yet.')}</div>
              {/each}
            </div>
          </div>
        {:else if step === 4}
          <div class="pairrow">
            <div class="qrcard small">
              <div class="qrhead"><Icon name="phone" size={28} sw={1.6} /></div>
              <div class="qr">{#if guideQr}{@html guideQr}{@render mid()}{/if}</div>
              <div class="cap">{tr('Scan with your phone')}</div>
            </div>
            <div class="copy">
              <p class="lead">{tr('Make a Siri shortcut: "play for 30 minutes". The guide page shows it step by step on your phone.')}</p>
              {#if !lanOn}
                <button class="lg-pill big" data-f data-default onclick={turnOnLan}><Icon name="wifi" size={24} />{tr('Turn on the home network')}</button>
              {:else}
                <div class="kv lg-inset quiet"><small>{tr('API address')}</small><span>{base}</span></div>
                <button class="lg-pill big" data-f data-default onclick={() => lapi && copy(lapi.token, tr('Token copied'))}><Icon name="key" size={24} />{tr('Copy token')}</button>
              {/if}
            </div>
          </div>
        {:else}
          <div class="hero">
            <div class="art lg-inset quiet done"><Icon name="check" size={96} sw={1.4} /></div>
            <div class="copy">
              <p class="lead">{tr('Apple Home is set up. Say "Hey Siri, turn on" and the name of a game.')}</p>
              <p class="hint">{tr('You can change games, the bridge name and the pairing any time in Settings.')}</p>
            </div>
          </div>
        {/if}
      {:else}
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
  .panel { width: 1280px; max-width: calc(100vw - 80px); height: 860px; max-height: calc(100vh - 80px); display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  @media (prefers-reduced-motion: reduce) { .panel { animation: none; } .pulse { animation: none !important; } }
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
  .hint.bad { color: #ffb25b; }
  ul, ol { margin: 0; padding-left: 24px; display: flex; flex-direction: column; gap: 10px; font-size: 1.125rem; line-height: 1.4; color: var(--dim); }
  .consent { padding: 20px 26px; border-radius: 26px; display: flex; flex-direction: column; gap: 10px; }
  .consent b { font-size: 1.1875rem; font-weight: 680; }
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
  .wait { color: #666; font-size: 1.0625rem; }
  .num { font-size: 2.5rem; font-weight: 740; letter-spacing: 0.1em; font-variant-numeric: tabular-nums; line-height: 1; }
  .cap { font-size: 1.0625rem; font-weight: 600; color: #444; }
  .steps { max-width: 560px; }
  .status { display: inline-flex; align-items: center; gap: 14px; padding: 16px 26px; border-radius: 22px; font-size: 1.1875rem; }
  .pulse { width: 14px; height: 14px; border-radius: 50%; background: #ffb25b; animation: beat 1.6s ease-in-out infinite; }
  .status.paired .pulse { background: #7be0a0; animation: none; }
  @keyframes beat { 50% { opacity: 0.35; transform: scale(0.8); } }
  .kv { display: flex; flex-direction: column; gap: 4px; padding: 16px 24px; border-radius: 22px; max-width: 100%; }
  .kv small { font-size: 0.9375rem; color: var(--dim); }
  .kv span { font-size: 1.25rem; font-weight: 640; word-break: break-all; font-variant-numeric: tabular-nums; }
  .games { display: flex; flex-direction: column; gap: 14px; min-height: 0; height: 100%; }
  .gtop { display: flex; align-items: center; gap: 14px; }
  .count { font-size: 1.125rem; color: var(--dim); min-width: 150px; }
  .find { flex: 1; height: 52px; padding: 0 22px; border-radius: 26px; border: 0; color: inherit; font-size: 1.0625rem; background: rgba(255, 255, 255, 0.06); }
  .glist { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; align-content: start; }
  .glist::-webkit-scrollbar { display: none; }
  .grow { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 60px; padding: 0 22px; border-radius: 20px; border: 0; color: inherit; font-size: 1.125rem; text-align: left; cursor: pointer; }
  .gname { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tick { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; border: 2px solid rgba(255, 255, 255, 0.25); flex: none; }
  .grow.on .tick { background: var(--ac); border-color: var(--ac); color: #0a0c14; }
  .muted { font-size: 1.125rem; color: var(--dim); padding: 6px 8px; }
  .voice { display: flex; flex-direction: column; gap: 16px; max-width: 900px; margin: 0 auto; align-items: flex-start; }
  .say { display: flex; align-items: center; gap: 18px; padding: 20px 30px; border-radius: 26px; font-size: 1.5rem; font-weight: 600; width: 100%; box-sizing: border-box; }
  .foot { display: flex; align-items: center; padding: 16px 52px 24px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .sp { flex: 1; }
  .foot .lg-pill { display: inline-flex; align-items: center; gap: 10px; height: 48px; padding: 0 24px; font-size: 1.0625rem; font-weight: 620; cursor: pointer; }
  .foot .back { color: var(--dim); }
  .foot .back:focus { color: #0a0c14; }
  .foot .nextb:disabled { opacity: 0.4; cursor: default; }
  @media (max-height: 800px) { .qr { width: 240px; height: 240px; } .art { width: 180px; height: 180px; } .panel { height: calc(100vh - 40px); max-height: calc(100vh - 40px); } }
</style>
