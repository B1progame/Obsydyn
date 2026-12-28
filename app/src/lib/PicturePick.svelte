<script lang="ts">
  // An own background chosen with the controller: screenshots taken in Obsydyn, or the Pictures folder.
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import { closeOv, setP, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, raw } from './lang.svelte'
  import { api, type Shot } from './api'
  import { extra, type Listing } from './b28yapi'
  import { setOwnWall } from './ownwall'

  const PAGE = 12
  let tab = $state<'shots' | 'folder'>('folder')
  let shots = $state<Shot[]>([])
  let rel = $state('')
  let listing = $state<Listing | null>(null)
  let page = $state(0)
  let thumbs = $state<Record<string, string>>({})
  let busy = $state(false)

  const join = (n: string) => (rel ? rel + '/' + n : n)
  const items = $derived(tab === 'shots'
    ? shots.map(s => ({ key: s.path, label: s.title, folder: false }))
    : [...(listing?.folders ?? []).map(n => ({ key: join(n), label: n, folder: true })), ...(listing?.pictures ?? []).map(n => ({ key: join(n), label: n, folder: false }))])
  const pages = $derived(Math.max(1, Math.ceil(items.length / PAGE)))
  const shown = $derived(items.slice(page * PAGE, (page + 1) * PAGE))

  const focus = () => setTimeout(() => focusFirst('[data-pick] [data-default]'), 80)
  async function go(next: string) {
    rel = next; page = 0; listing = null
    listing = await extra.picturesList(next).catch(e => { toast(tr(String(e))); return { folders: [], pictures: [] } })
    focus()
  }
  onMount(() => { api.listScreenshots().then(l => (shots = l)).catch(() => {}); go('') })

  // only the pictures on the page are read
  $effect(() => {
    for (const i of shown) {
      if (i.folder || thumbs[i.key] !== undefined) continue
      if (tab === 'shots') thumbs[i.key] = shots.find(s => s.path === i.key)?.thumb ?? ''
      else { thumbs[i.key] = ''; extra.picturesImage(i.key, true).then(u => (thumbs[i.key] = u)).catch(() => {}) }
    }
  })
  async function choose(i: { key: string; folder: boolean }) {
    if (i.folder) return go(i.key)
    if (busy) return
    busy = true
    try {
      const src = tab === 'shots' ? await api.screenshotImage(i.key) : await extra.picturesImage(i.key, false)
      if (await setOwnWall(src)) { await setP('wall', 'picture'); toast('Background set'); closeOv('picpick') }
    } catch (e) { toast(tr(String(e)), 5000) }
    busy = false
  }
  function back() {
    if (tab === 'folder' && rel) go(rel.split('/').slice(0, -1).join('/'))
    else closeOv('picpick')
  }
  $effect(() => { backHandlers.picpick = back; return () => { delete backHandlers.picpick } })
  const turn = (d: number) => { page = (page + d + pages) % pages }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="pp lg-scrim" onclick={e => { if (e.target === e.currentTarget) closeOv('picpick') }}>
  <div class="panel lg" data-ov data-pick>
    <header>
      <div class="mark lg-orb"><Icon name="image" size={38} /></div>
      <div class="head">
        <div class="lg-cap">{tr('Background')}</div>
        <h2>{tab === 'folder' && rel ? raw(rel) : tr('Choose a picture')}</h2>
      </div>
      <button class="btn sm" class:primary={tab === 'folder'} data-f onclick={() => { tab = 'folder'; page = 0 }}>{tr('Pictures folder')}</button>
      <button class="btn sm" class:primary={tab === 'shots'} data-f onclick={() => { tab = 'shots'; page = 0 }}>{tr('Screenshots')}</button>
      <button class="btn sm" data-f onclick={back}>{tr('Back')}</button>
    </header>
    <div class="grid">
      {#each shown as i, n (i.key)}
        <button class="it lg-inset" class:dir={i.folder} data-f data-default={n === 0 ? '' : undefined} aria-label={raw(i.label)} onclick={() => choose(i)}>
          {#if i.folder}<Icon name="folder" size={54} sw={1.3} />{:else if thumbs[i.key]}<img src={thumbs[i.key]} alt="" />{/if}
          <span>{raw(i.label)}</span>
        </button>
      {/each}
      {#if !items.length && (tab === 'shots' || listing)}<div class="none">{tr('No pictures here.')}</div>{/if}
    </div>
    {#if pages > 1}
      <footer>
        <button class="btn sm" data-f aria-label={tr('Previous page')} onclick={() => turn(-1)}><Icon name="left" size={22} /></button>
        <span>{raw(`${page + 1} / ${pages}`)}</span>
        <button class="btn sm" data-f aria-label={tr('Next page')} onclick={() => turn(1)}><Icon name="right" size={22} /></button>
      </footer>
    {/if}
  </div>
</div>

<style>
  .pp { z-index: 66; }
  .panel { width: 1400px; height: 900px; display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 18px; padding: 30px 48px 20px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 80px; border-radius: 26px; margin-right: 8px; }
  .head { flex: 1; min-width: 0; }
  h2 { font-size: 2rem; font-weight: 750; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(3, 1fr); gap: 20px; padding: 28px 48px; }
  .it { position: relative; min-height: 0; border-radius: 26px; overflow: hidden; display: grid; place-items: center; }
  .it img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .it span { position: absolute; left: 0; right: 0; bottom: 0; padding: 24px 16px 10px; background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), transparent); font-size: 1rem; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .it:focus { outline: none; transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 24px 60px rgba(0, 0, 0, 0.6); z-index: 2; }
  .none { grid-column: 1 / -1; place-self: center; color: var(--dim); }
  footer { display: flex; justify-content: center; align-items: center; gap: 22px; padding: 0 0 24px; color: var(--dim); }
</style>
