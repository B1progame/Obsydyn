<script lang="ts">
  import { locale } from './lang.svelte'
  import Icon from './Icon.svelte'
  import { shots, loadShots, capture, toast, openOv } from './state.svelte'
  import { api, type Shot, type ShareInfo } from './api'
  import { backHandlers } from './nav'
  let view = $state<Shot | null>(null)
  let full = $state('')
  const when = (ts: number) => new Date(ts).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
  // sharing: one picture or clip goes to a phone once, over the home network, for 10 minutes
  let share = $state<ShareInfo | null>(null)
  let left = $state(0)
  let clips = $state<[string, string, number, number][]>([])
  async function send(path: string) { try { share = await api.shareCapture(path) } catch (e) { toast(String(e)) } }
  $effect(() => { if (!share) return; const end = Date.now() + share.secs * 1000; left = share.secs; const i = setInterval(() => { left = Math.max(0, Math.round((end - Date.now()) / 1000)); if (!left) share = null }, 1000); return () => clearInterval(i) })
  $effect(() => { loadShots(); api.listClips().then(c => (clips = c)).catch(() => {}) })
  $effect(() => { if (!share) return; backHandlers._share = () => (share = null); return () => { delete backHandlers._share } })
  $effect(() => { if (!view) return; backHandlers._page = () => (view = null); return () => { delete backHandlers._page } })
  async function open(c: Shot) { view = c; full = ''; full = await api.screenshotImage(c.path).catch(() => c.thumb) }
  async function del(c: Shot) {
    try { await api.deleteScreenshot(c.path); await loadShots(); view = null; toast('Deleted') } catch (e) { toast(String(e)) }
  }
</script>

<section class="pg scroll">
  <div class="bar">
    <button class="btn primary" data-f data-default onclick={() => capture()}><Icon name="camera" size={24} />Take screenshot</button>
    <button class="btn" data-f onclick={() => openOv('clipstudio')}><Icon name="film" size={24} />Cut and send clips</button>
    <button class="btn" data-f onclick={() => api.openScreenshots().catch(() => toast('Needs the Obsydyn app'))}><Icon name="folder" size={24} />Open the folder</button>
  </div>
  {#if !shots.list.length}
    <div class="empty glass"><span class="ei"><Icon name="camera" size={52} sw={1.3} /></span><b>Nothing here yet.</b><span>Screenshots are saved as PNG files in Pictures/Obsydyn. During a game, press the Home button and choose Screenshot.</span></div>
  {:else}
    <div class="lead">Screenshots are saved as PNG files in Pictures/Obsydyn. During a game, press the Home button and choose Screenshot.</div>
  {/if}
  {#if clips.length}
    <div class="lead">Clips</div>
    <div class="clips">
      {#each clips as c (c[0])}
        <div class="clip lg-inset"><Icon name="rec" size={24} /><span class="cn">{c[1]}<small>{when(c[2])} · {(c[3] / 1e6).toFixed(0)} MB</small></span><button class="btn sm" data-f onclick={() => send(c[0])}><Icon name="phone" size={20} />Send to phone</button></div>
      {/each}
    </div>
  {/if}
  <div class="gal">
    {#each shots.list as c (c.path)}
      <button class="cap plain" data-f onclick={() => open(c)}>
        {#if c.thumb}<img class="th" src={c.thumb} alt="" />{/if}
        <span class="cs"></span>
        <span class="ct">{c.title}<small>{when(c.ts)}</small></span>
      </button>
    {/each}
  </div>
</section>

{#if view}
  <div class="vw" data-ov>
    {#if full}<img class="img" src={full} alt="" />{/if}
    <div class="info glass"><b>{view.title}</b><span>{when(view.ts)}</span>
      <button class="btn sm" data-f data-default onclick={() => view && send(view.path)}><Icon name="phone" size={20} />Send to phone</button>
      <button class="btn sm danger" data-f onclick={() => view && del(view)}>Delete</button>
      <button class="btn sm" data-f onclick={() => (view = null)}>Close</button></div>
  </div>
{/if}

{#if share}
  <div class="vw shr" data-ov>
    <div class="info glass col">
      <b>{share.name}</b>
      <div class="qrimg">{@html share.qr}</div>
      <span>Scan with your phone on the same Wi-Fi. It downloads once. {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left.</span>
      <button class="btn sm" data-f data-default onclick={() => (share = null)}>Done</button>
    </div>
  </div>
{/if}

<style>
  .empty { margin: 90px auto 0; max-width: 640px; padding: 48px 56px; border-radius: 44px; display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; }
  .empty b { font-size: 1.75rem; font-weight: 700; }
  .empty > span:last-child { font-size: 1.1875rem; line-height: 1.5; color: var(--dim); }
  .ei { width: 108px; height: 108px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(120% 120% at 30% 15%, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3); margin-bottom: 6px; }
  .cap:focus-visible { outline: none; }
  .shr { z-index: 70; background: rgba(5, 6, 10, 0.86); display: grid; place-items: center; }
  .shr .info { position: static; transform: none; }
  .info.col { flex-direction: column; padding: 28px 36px; text-align: center; max-width: 520px; }
  .qrimg { width: 260px; height: 260px; border-radius: 20px; overflow: hidden; background: #fff; } .qrimg :global(svg) { width: 100%; height: 100%; display: block; }
  .clips { display: flex; flex-direction: column; gap: 10px; margin-bottom: 18px; }
  .clip { display: flex; align-items: center; gap: 16px; padding: 12px 20px; border-radius: 28px; }
  .cn { flex: 1; display: flex; flex-direction: column; font-weight: 650; } .cn small { color: var(--dim); font-weight: 500; }
  .gal { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; padding: 10px 6px; }
  .cap { position: relative; aspect-ratio: 16 / 10; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; }
  .cap:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 30px 70px rgba(0, 0, 0, 0.6); z-index: 3; }
  .cs { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), transparent 60%); }
  .ct { position: absolute; left: 18px; right: 18px; bottom: 14px; font-size: 1.25rem; font-weight: 700; display: flex; flex-direction: column; gap: 3px; } .ct small { font-size: 0.9rem; color: var(--dim); font-weight: 500; }
  .vw { position: absolute; inset: 0; z-index: 66; background: #05060a; }
  .img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .th { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .info { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); display: flex; align-items: center; gap: 18px; padding: 16px 26px; border-radius: 40px; font-size: 1.1875rem; }
  .info span { color: var(--dim); }
</style>
