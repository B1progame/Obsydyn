<script lang="ts">
  // Cut a clip with the controller (start, end, preview, save as a new file) and send one to the phone.
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import { closeOv, toast, pid } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { extra, type Clip, type ClipSent } from './b28yapi'
  import { clock, nudge, STEP } from './cliptime'

  let clips = $state<Clip[] | null>(null)
  let cur = $state<Clip | null>(null)
  let src = $state('')
  let video = $state<HTMLVideoElement>()
  let length = $state(0)
  let at = $state(0)
  let from = $state(0)
  let to = $state(0)
  let playing = $state<'' | 'all' | 'cut'>('')
  let saving = $state(false)
  let missing = $state<string | null>(null)
  let sent = $state<ClipSent | null>(null)
  let sending = $state<'waiting' | 'offered' | 'done'>('waiting')

  const when = (ts: number) => new Date(ts).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
  const mb = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`
  const load = () => extra.clipLibrary().then(v => (clips = v)).catch(() => (clips = []))
  load()
  extra.clipTrimMissing().then(v => (missing = v)).catch(() => {})
  onMount(() => { setTimeout(() => focusFirst('[data-studio] [data-default]'), 80) })

  async function open(c: Clip) {
    cur = c; length = 0; at = 0; from = 0; to = 0; playing = ''
    src = await extra.clipSrc(c.id)
    // no video in a browser: a stand-in length, so the page can be looked at
    if (!src) { length = 30; to = 30 }
    setTimeout(() => focusFirst('[data-studio] [data-default]'), 80)
  }
  function ready() { if (!video) return; length = video.duration; to = video.duration }
  function seek(t: number) { at = t; if (video) video.currentTime = t }
  function move(which: 'from' | 'to', d: number) {
    const v = nudge(which, d * STEP, from, to, length)
    if (which === 'from') from = v; else to = v
    video?.pause(); playing = ''; seek(v)
  }
  function play(mode: 'all' | 'cut') {
    if (playing === mode) { video?.pause(); playing = ''; return }
    playing = mode
    if (mode === 'cut') seek(from)
    else if (at >= length - 0.1) seek(0)
    video?.play().catch(() => (playing = ''))
  }
  function tick() {
    if (!video) return
    at = video.currentTime
    if (playing === 'cut' && at >= to) { video.pause(); playing = '' }
  }
  function adj(node: HTMLElement, which: 'from' | 'to') {
    const h = (e: Event) => move(which, (e as CustomEvent).detail)
    node.addEventListener('adjust', h)
    return { destroy: () => node.removeEventListener('adjust', h) }
  }
  async function save() {
    if (!cur || saving) return
    saving = true; video?.pause(); playing = ''
    try {
      const made = await extra.clipTrim(cur.id, Math.round(from * 1000), Math.round(to * 1000))
      await load()
      toast(tf('Saved as {0}. The original is unchanged.', raw(made.name)), 6000)
    } catch (e) { toast(tr(String(e)), 6000) }
    saving = false
  }
  async function send(c: Clip) {
    try { video?.pause(); playing = ''; sent = await extra.clipSend(c.id, pid() ?? 0); sending = 'waiting'; setTimeout(() => focusFirst('[data-send] [data-f]'), 80) } catch (e) { toast(tr(String(e)), 6000) }
  }
  // a download the phone already shows stays good after closing; one nobody received is taken back
  function stopSend() { sent = null; if (sending === 'waiting') extra.clipSendStop().catch(() => {}); setTimeout(() => focusFirst('[data-studio] [data-default]'), 60) }
  $effect(() => {
    if (!sent) return
    const i = setInterval(() => extra.clipSendState().then(s => (sending = s)).catch(() => {}), 1500)
    return () => clearInterval(i)
  })
  function back() {
    if (sent) stopSend()
    else if (cur) { cur = null; setTimeout(() => focusFirst('[data-studio] [data-default]'), 60) }
    else closeOv('clipstudio')
  }
  $effect(() => { backHandlers.clipstudio = back; return () => { delete backHandlers.clipstudio } })
  const pct = (t: number) => (length ? (t / length) * 100 : 0)
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="cs lg-scrim" onclick={e => { if (e.target === e.currentTarget) closeOv('clipstudio') }}>
  <div class="panel lg" data-ov data-studio>
    <header>
      <div class="mark lg-orb"><Icon name="film" size={38} /></div>
      <div class="head">
        <div class="lg-cap">{tr('Captures')}</div>
        <h2>{cur ? raw(cur.name) : tr('Cut and send clips')}</h2>
      </div>
      <button class="btn sm" data-f onclick={back}>{cur ? tr('Back') : tr('Close')}</button>
    </header>

    {#if !cur}
      <div class="body scroll">
        {#if clips && !clips.length}
          <div class="none">{tr('No clips yet. During a game, press the Home button and choose Record that.')}</div>
        {/if}
        {#each clips ?? [] as c, i (c.id)}
          <button class="clip lg-inset" data-f data-default={i === 0 ? '' : undefined} onclick={() => open(c)}>
            <Icon name="rec" size={24} /><span class="cn">{raw(c.name)}<small>{raw(`${when(c.ts)} · ${mb(c.bytes)}`)}</small></span><Icon name="right" size={22} />
          </button>
        {/each}
      </div>
    {:else}
      <div class="body edit">
        <div class="stage">
          {#if src}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video bind:this={video} {src} preload="auto" playsinline onloadedmetadata={ready} ontimeupdate={tick} onended={() => (playing = '')}></video>
          {:else}
            <div class="noprev"><Icon name="film" size={64} sw={1.2} /></div>
          {/if}
        </div>
        <div class="line" role="img" aria-label={tr('The part that is kept')}>
          <i class="keep" style:left="{pct(from)}%" style:width="{pct(to - from)}%"></i>
          <i class="head-at" style:left="{pct(at)}%"></i>
        </div>
        <div class="times"><span>{clock(from)}</span><b>{tf('{0} selected', clock(Math.max(0, to - from)))}</b><span>{clock(to)}</span></div>
        {#if missing}<div class="warn">{tr(missing)}</div>{/if}
        <div class="row">
          <button class="btn" data-f data-adj use:adj={'from'} data-default onclick={() => { from = nudge('from', at - from, from, to, length) }}><Icon name="left" size={22} />{tf('Start {0}', clock(from))}<Icon name="right" size={22} /></button>
          <button class="btn" data-f data-adj use:adj={'to'} onclick={() => { to = nudge('to', at - to, from, to, length) }}><Icon name="left" size={22} />{tf('End {0}', clock(to))}<Icon name="right" size={22} /></button>
        </div>
        <div class="hint">{tr('Left and right move the mark. Press to set it where the video stands.')}</div>
        <div class="row">
          <button class="btn sm" data-f onclick={() => play('all')}><Icon name={playing === 'all' ? 'pause' : 'play'} size={20} />{playing === 'all' ? tr('Pause') : tr('Play video')}</button>
          <button class="btn sm" data-f onclick={() => play('cut')}><Icon name="eye" size={20} />{tr('Preview the cut')}</button>
          <button class="btn sm primary" data-f disabled={!!missing || saving || !length} onclick={save}><Icon name="check" size={20} />{saving ? tr('Saving...') : tr('Save as new clip')}</button>
          <button class="btn sm" data-f onclick={() => cur && send(cur)}><Icon name="phone" size={20} />{tr('Send to phone')}</button>
        </div>
      </div>
    {/if}
  </div>

  {#if sent}
    <div class="over">
      <div class="send lg" data-ov data-send>
        <b>{raw(sent.name)}</b>
        {#if sending === 'waiting'}
          <div class="qr">{@html sent.qr}</div>
          <p>{tr('Join with your phone on the same Wi-Fi as this profile. The download then appears on the phone.')}</p>
        {:else if sending === 'offered'}
          <Icon name="phone" size={72} sw={1.3} />
          <p>{tr('Your phone shows the download now. It works once, within 10 minutes.')}</p>
        {:else}
          <Icon name="check" size={72} sw={1.3} />
          <p>{tr('This download is used up or has expired.')}</p>
        {/if}
        <button class="btn sm" data-f data-default onclick={stopSend}>{sending === 'waiting' ? tr('Cancel') : tr('Done')}</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .cs { z-index: 64; }
  .panel { width: 1180px; height: 940px; display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 28px; padding: 30px 48px 20px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 80px; border-radius: 26px; }
  .head { flex: 1; min-width: 0; }
  h2 { font-size: 2rem; font-weight: 750; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .body { flex: 1; min-height: 0; padding: 24px 48px 30px; display: flex; flex-direction: column; gap: 12px; }
  .none { margin: auto; max-width: 620px; text-align: center; color: var(--dim); font-size: 1.25rem; line-height: 1.5; }
  .clip { display: flex; align-items: center; gap: 18px; padding: 16px 26px; border-radius: 30px; text-align: left; flex: none; }
  .clip:focus { background: rgba(255, 255, 255, 0.16); color: #fff; box-shadow: 0 0 0 4px #fff; }
  .cn { flex: 1; display: flex; flex-direction: column; font-weight: 650; font-size: 1.25rem; min-width: 0; } .cn small { color: var(--dim); font-weight: 500; font-size: 1rem; }
  .edit { gap: 14px; align-items: stretch; }
  .stage { flex: 1; min-height: 0; border-radius: 30px; background: #000; overflow: hidden; display: grid; place-items: center; }
  video { width: 100%; height: 100%; object-fit: contain; }
  .noprev { color: rgba(255, 255, 255, 0.25); }
  .line { position: relative; height: 16px; border-radius: 8px; background: rgba(255, 255, 255, 0.12); flex: none; }
  .keep { position: absolute; top: 0; bottom: 0; border-radius: 8px; background: color-mix(in srgb, var(--ac) 75%, #fff); }
  .head-at { position: absolute; top: -7px; bottom: -7px; width: 4px; margin-left: -2px; border-radius: 2px; background: #fff; box-shadow: 0 0 10px rgba(0, 0, 0, 0.7); }
  .times { display: flex; justify-content: space-between; color: var(--dim); font-variant-numeric: tabular-nums; font-size: 1.05rem; } .times b { color: #fff; }
  .row { display: flex; gap: 16px; justify-content: center; flex-wrap: wrap; }
  .hint { text-align: center; color: var(--dim); font-size: 1rem; }
  .warn { text-align: center; color: #fbbf24; font-size: 1.05rem; }
  button:disabled { opacity: 0.45; }
  .over { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(5, 6, 10, 0.8); }
  .send { width: 560px; padding: 36px 44px; display: flex; flex-direction: column; align-items: center; gap: 18px; text-align: center; font-size: 1.15rem; }
  .send p { color: var(--dim); line-height: 1.5; }
  .qr { width: 260px; height: 260px; border-radius: 22px; overflow: hidden; background: #fff; } .qr :global(svg) { width: 100%; height: 100%; display: block; }
</style>
