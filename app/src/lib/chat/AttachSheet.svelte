<script lang="ts">
  // Adding to a chat: one of the stickers, or photos, GIFs and videos (from this PC with the system
  // dialog, Obsydyn's own screenshots and clips, or the camera where there is one).
  import { onMount } from 'svelte'
  import { tr, tf } from '../lang.svelte'
  import Keys from '../Keys.svelte'
  import TextCaret from '../TextCaret.svelte'
  import { call, on } from '../online.svelte'
  import { native } from '../api'
  import { focusFirst } from '../nav'
  import Camera from './Camera.svelte'
  import StickerPicker from './StickerPicker.svelte'
  import type { StickerId } from './web/stickers/ids'
  import { prepare, PrepareError, type Prepared } from './web/media/prepare'
  import { sendSticker, sendGame, sendMedia, directWorks } from './engine.svelte'
  import { gameOf, recentFirst } from './playgame'
  import { app } from '../state.svelte'
  import Art from '../Art.svelte'

  let { mode, conv, onclose, onwebsite }: { mode: 'stickers' | 'media' | 'game'; conv: string; onclose: () => void; onwebsite: () => void } = $props()
  type Source = { token: number; name: string; mime: string; size: number; ts: number; thumb: string }
  let step = $state<'choose' | 'gallery' | 'camera' | 'send' | 'caption'>('choose')
  let gallery = $state<Source[]>([]), marked = $state<Source[]>([])
  let ready = $state<{ p: Prepared; url: string }[]>([])
  let caption = $state(''), busy = $state(false), problem = $state(''), camera = $state(false)

  const go = (s: typeof step) => { step = s; problem = ''; setTimeout(() => focusFirst(), 60) }
  onMount(() => {
    setTimeout(() => focusFirst(), 60)
    navigator.mediaDevices?.enumerateDevices?.().then(d => (camera = d.some(x => x.kind === 'videoinput')), () => {})
    return () => ready.forEach(r => URL.revokeObjectURL(r.url))
  })

  async function read(s: Source): Promise<Blob> {
    const { invoke } = await import('@tauri-apps/api/core')
    const parts: ArrayBuffer[] = []
    for (let offset = 0; ; ) {
      const part = await invoke<ArrayBuffer>('chat_source_read', { token: s.token, offset })
      if (!part.byteLength) break
      parts.push(part); offset += part.byteLength
    }
    return new Blob(parts, { type: s.mime })
  }
  async function add(files: (() => Promise<Blob>)[]) {
    busy = true; problem = ''
    for (const f of files.slice(0, 10 - ready.length)) {
      try {
        const p = await prepare(await f())
        ready.push({ p, url: URL.createObjectURL(p.file) })
      } catch (e) { problem = e instanceof PrepareError && e.code === 'tooBig' ? tr('That file is too large.') : tr('That file cannot be sent.') }
    }
    busy = false
    if (ready.length) { step = 'send'; setTimeout(() => focusFirst(), 60) }
  }
  let browse = $state<HTMLInputElement>()
  async function pick() {
    if (!native) return browse?.click()
    try { const list = await call<Source[]>('chat_pick'); await add(list.map(s => () => read(s))) } catch { problem = tr('That file cannot be sent.') }
  }
  async function openGallery() {
    marked = []
    go('gallery')
    try { gallery = await call<Source[]>('chat_gallery') ?? [] } catch { gallery = [] }
  }
  const mark = (s: Source) => (marked = marked.some(x => x.token === s.token) ? marked.filter(x => x.token !== s.token) : marked.length < 10 ? [...marked, s] : marked)
  async function send() {
    if (busy) return
    busy = true
    const ok = await sendMedia(conv, ready.map(r => r.p), caption.trim())
    busy = false
    if (ok) onclose(); else problem = on.error
  }
  async function sticker(id: StickerId) { onclose(); await sendSticker(conv, id) }
  let query = $state('')
  const shown = $derived(recentFirst(app.games, app.recent).filter(g => g.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 80))
  async function game(g: (typeof app.games)[number]) {
    onclose()
    // the cover goes along for a friend who does not have the game; without one the card shows letters
    const p = await import('@tauri-apps/api/core').then(m => m.invoke<string | null>('game_picture', { id: g.id })).catch(() => null)
    await sendGame(conv, { ...gameOf(g.id, g.title), ...(p ? { p } : {}) })
  }
  const day = (ts: number) => new Date(ts).toLocaleDateString()
</script>

<div class="scrim lg-scrim">
  <div class="sheet lg" data-ov>
    <div class="lg-title">{mode === 'stickers' ? tr('Stickers') : mode === 'game' ? tr('Send a game') : tr('Photos and clips')}</div>

    {#if mode === 'game'}
      <input class="lg-field find" data-f bind:value={query} placeholder={tr('Search games')} aria-label={tr('Search games')} autocomplete="off" />
      <div class="mygames">
        {#each shown as g, i (g.id)}
          <button class="gamerow" data-f data-default={i === 0 ? '' : undefined} onclick={() => game(g)}><span class="pic"><Art {g} soon /></span><span data-raw>{g.title}</span></button>
        {:else}<p>{tr('No game found.')}</p>{/each}
      </div>
    {:else if mode === 'stickers'}
      <StickerPicker onpick={sticker} />
    {:else if !directWorks()}
      <p>{tr('This system cannot connect devices directly, so photos and videos stay on the website.')}</p>
      <button class="lg-pill pri" data-f data-default onclick={onwebsite}>{tr('Open the website')}</button>
    {:else if step === 'choose'}
      <p>{tr('Files go directly from device to device. The other side has to be online once to get them.')}</p>
      <button class="lg-pill" data-f data-default onclick={openGallery}>{tr('Screenshots and clips')}</button>
      <button class="lg-pill" data-f onclick={pick}>{tr('Choose files from this PC')}</button>
      {#if camera}<button class="lg-pill" data-f onclick={() => go('camera')}>{tr('Take a photo')}</button>{/if}
      <input bind:this={browse} type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" hidden onchange={e => add([...(e.currentTarget.files ?? [])].map(f => async () => f))} />
    {:else if step === 'gallery'}
      {#if !gallery.length}<p>{tr('No screenshots or clips yet.')}</p>{/if}
      <div class="gallery">
        {#each gallery as s, i (s.token)}
          <button class="shot" data-f data-default={i === 0 ? '' : undefined} aria-pressed={marked.some(x => x.token === s.token)} onclick={() => mark(s)}>
            {#if s.thumb}<img src={s.thumb} alt="" />{:else}<span class="clip">{s.mime.startsWith('video') ? tr('Clip') : tr('Screenshot')}</span>{/if}
            <span data-raw>{s.name}</span>
            <small data-raw>{day(s.ts)} · {(s.size / 1048576).toFixed(1)} MB</small>
          </button>
        {/each}
      </div>
      <div class="row">
        <button class="lg-pill" data-f onclick={() => go('choose')}>{tr('Back')}</button>
        <button class="lg-pill pri" data-f disabled={!marked.length || busy} onclick={() => add(marked.map(s => () => read(s)))}>{tf('Use {0}', marked.length)}</button>
      </div>
    {:else if step === 'camera'}
      <Camera onphoto={b => add([async () => b])} onclose={() => go('choose')} />
    {:else if step === 'caption'}
      <div class="field lg-field"><TextCaret value={caption} placeholder="Add a caption" /></div>
      <Keys bind:value={caption} onenter={() => go('send')} max={500} phone={false} />
      <div class="row"><button class="lg-pill pri" data-f data-default onclick={() => go('send')}>{tr('Done')}</button></div>
    {:else}
      <div class="chosen">
        {#each ready as r (r.url)}
          {#if r.p.kind === 'video'}<video src={r.url} muted preload="metadata"></video>{:else}<img src={r.url} alt="" />{/if}
        {/each}
      </div>
      <button class="lg-pill quiet" data-f onclick={() => go('caption')}>{#if caption}<span data-raw>{caption}</span>{:else}{tr('Add a caption')}{/if}</button>
      <div class="row">
        <button class="lg-pill" data-f onclick={() => { ready.forEach(r => URL.revokeObjectURL(r.url)); ready = []; go('choose') }}>{tr('Back')}</button>
        <button class="lg-pill pri" data-f data-default disabled={busy} onclick={send}>{busy ? tr('Sending…') : tr('Send')}</button>
      </div>
    {/if}

    {#if busy && step !== 'send'}<p role="status">{tr('Preparing…')}</p>{/if}
    {#if problem}<p class="err" role="alert">{problem}</p>{/if}
    {#if step === 'choose' || mode !== 'media'}<button class="lg-pill quiet" data-f onclick={onclose}>{tr('Cancel')}</button>{/if}
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .sheet { width: min(1000px, 94%); max-height: 94%; overflow-y: auto; padding: 30px 34px; display: flex; flex-direction: column; gap: 14px; }
  p { margin: 0; color: var(--dim); line-height: 1.45; }
  .gamerow { display: flex; gap: 12px; justify-content: flex-end; }
  .find { width: 100%; box-sizing: border-box; }
  .mygames { display: grid; justify-items: stretch; gap: 6px; max-height: 460px; overflow-y: auto; padding: 4px; }
  .gamerow { display: flex; justify-content: flex-start; align-items: center; gap: 16px; padding: 8px; border: 0; border-radius: 18px; background: rgba(255, 255, 255, 0.06); color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .gamerow:focus { box-shadow: 0 0 0 3px #fff; }
  .gamerow .pic { position: relative; flex: none; width: 64px; height: 64px; border-radius: 12px; overflow: hidden; }
  .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; overflow-y: auto; min-height: 0; max-height: 480px; padding: 6px; }
  .shot { display: flex; flex-direction: column; gap: 4px; padding: 8px; border: 2px solid transparent; border-radius: 18px; background: rgba(255, 255, 255, 0.05); color: inherit; font: inherit; text-align: left; min-width: 0; }
  .shot[aria-pressed='true'] { border-color: var(--ac); background: color-mix(in srgb, var(--ac) 18%, transparent); }
  .shot img, .shot .clip { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 12px; }
  .shot .clip { display: grid; place-items: center; background: rgba(0, 0, 0, 0.4); color: var(--dim); }
  .shot > span[data-raw] { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .shot small { color: var(--faint); }
  .chosen { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .chosen img, .chosen video { max-width: 260px; max-height: 220px; border-radius: 16px; }
  .field { min-height: 62px; padding-top: 12px; padding-bottom: 12px; }
  .err { color: #ffc2b8; }
</style>
