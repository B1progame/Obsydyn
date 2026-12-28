<script lang="ts">
  // The profile's own screensaver pictures: add them from a phone (QR code) or from this PC, look, delete.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { closeOv, gs, setG, profile, pid, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import { viewerIsAdult } from './rahmenstate.svelte'

  const me = pid()
  const child = profile()?.kind.kind === 'full' && !viewerIsAdult()
  const allowed = $derived(!child || gs('pics_kids', 'false') === 'true')
  let qr = $state(''), url = $state(''), over = $state(false), names = $state<string[]>([]), open = $state(''), big = $state('')
  const thumbs: Record<string, string> = $state({})

  async function load() {
    const l = await api.picsList(me).catch(() => [] as string[])
    for (const n of l) if (!thumbs[n]) thumbs[n] = await api.picsImage(me, n, true).catch(() => '')
    names = l
  }
  let expiry: ReturnType<typeof setTimeout>
  async function code() {
    if (!allowed) return
    try {
      const c = await api.picsOpen(me)
      qr = c.qr; url = c.url; over = false
      clearTimeout(expiry); expiry = setTimeout(() => (over = true), c.minutes * 60_000)
    } catch (e) { toast(String(e)) }
  }
  async function fromPc() {
    const path = await api.pickPath(false, tr('Choose a picture'))
    if (!path) return
    const n = await api.picsAddFiles(me, [path]).catch(() => 0)
    if (!n) toast('That picture could not be added. JPEG, PNG or WebP up to 25 MB work.')
    await load()
  }
  async function view(n: string) { open = n; big = await api.picsImage(me, n).catch(() => ''); setTimeout(() => focusFirst('[data-keep]'), 60) }
  async function remove() {
    await api.picsDelete(me, open).catch(e => toast(String(e)))
    open = ''; await load(); setTimeout(() => focusFirst(), 60)
  }
  function back() { if (open) { open = ''; setTimeout(() => focusFirst(), 60) } else closeOv('ownpics') }

  onMount(() => {
    code(); load()
    const t = setInterval(load, 2000)
    setTimeout(() => focusFirst('[data-default]'), 80)
    backHandlers.ownpics = back
    return () => { clearInterval(t); clearTimeout(expiry); api.picsClose().catch(() => {}); delete backHandlers.ownpics }
  })
</script>

<div class="op lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Add your pictures')}>
  <div class="card lg" data-ov>
    <header>
      <div><h1>{tr('Add your pictures')}</h1><p class="note">{tf('{0} of 200 pictures. They stay on this PC.', names.length)}</p></div>
      <button class="lg-pill" data-f onclick={() => closeOv('ownpics')}>{tr('Close')}</button>
    </header>
    <div class="cols">
      <div class="side">
        {#if !allowed}
          <p class="note">{tr('A parent can allow this.')}</p>
        {:else}
          {#if over}
            <p class="note">{tr('The code has expired.')}</p>
            <button class="lg-pill pri" data-f onclick={code}>{tr('New code')}</button>
          {:else if qr}
            <div class="qr" title={raw(url)}>{@html qr}</div>
            <p class="note">{tr('Scan with your phone. It must be on the same Wi-Fi as this PC.')}</p>
            <p class="note small">{tr('Page does not open? Check the Wi-Fi, and whether the firewall lets Obsydyn use private networks.')}</p>
          {/if}
          <button class="lg-pill" data-f data-default onclick={fromPc}><Icon name="image" size={24} />{tr('Choose from this PC')}</button>
        {/if}
        {#if viewerIsAdult()}
          <button class="lg-pill sm" data-f aria-pressed={gs('pics_kids', 'false') === 'true'} onclick={() => setG('pics_kids', gs('pics_kids', 'false') === 'true' ? 'false' : 'true')}>{gs('pics_kids', 'false') === 'true' ? tr('Children may add pictures: on') : tr('Children may add pictures: off')}</button>
        {/if}
      </div>
      <div class="grid scroll">
        {#each names as n (n)}
          <button class="pic" data-f aria-label={tr('Picture')} onclick={() => view(n)}>{#if thumbs[n]}<img src={thumbs[n]} alt="" />{/if}</button>
        {:else}
          <p class="note">{tr('No pictures yet.')}</p>
        {/each}
      </div>
    </div>
  </div>
  {#if open}
    <div class="one" data-ov>
      {#if big}<img src={big} alt="" />{/if}
      <div class="acts">
        <button class="lg-pill pri" data-f data-keep data-default onclick={back}>{tr('Back')}</button>
        <button class="lg-pill" data-f onclick={remove}>{tr('Delete')}</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .op { position: absolute; inset: 0; z-index: 84; display: grid; place-items: center; }
  .card { width: 1560px; height: 880px; border-radius: 36px; padding: 40px 48px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
  h1 { font-size: 2rem; font-weight: 760; }
  .note { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; }
  .small { font-size: 0.875rem; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 420px 1fr; gap: 40px; }
  .side { display: flex; flex-direction: column; gap: 16px; align-items: center; text-align: center; min-height: 0; }
  .qr { width: 280px; height: 280px; flex: none; padding: 16px; background: #fff; border-radius: 24px; }
  .qr :global(svg) { width: 100%; height: 100%; }
  .grid { overflow-y: auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; align-content: start; padding: 36px; margin: -28px; }
  .pic { aspect-ratio: 16 / 9; border: 0; padding: 0; border-radius: 18px; overflow: hidden; background: rgba(255, 255, 255, 0.07); }
  .pic img { width: 100%; height: 100%; object-fit: cover; }
  .one { position: absolute; inset: 0; z-index: 1; background: rgba(0, 0, 0, 0.94); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px; }
  .one img { max-width: 1700px; max-height: 900px; object-fit: contain; }
  .acts { display: flex; gap: 14px; }
</style>
