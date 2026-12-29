<script lang="ts">
  // All wallpapers with a small preview: the ones in the app and the ones that came from GitHub.
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import { closeOv, openOv, pv, setP } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { raw, tr } from './lang.svelte'
  import { WALLS, WALL_NAMES } from './theme'
  import { look, netName, wallApi, walls } from './wallnet.svelte'

  const PAGE = 12
  const pics = import.meta.glob<string>('../assets/land/*.jpg', { eager: true, query: '?url', import: 'default' })
  const wall = $derived(pv('wall', 'theme'))
  type Item = { v: string; label: string; pic?: string; icon?: string; net?: string; live?: boolean }
  const own: Item[] = WALLS.map(w => ({ v: w, label: tr(WALL_NAMES[w] ?? (w === 'theme' ? 'Theme' : 'Plain')), pic: pics[`../assets/land/${w}.jpg`],
    icon: w === 'theme' ? 'palette' : w === 'picture' ? 'image' : w === 'gameart' ? 'pad' : 'moon', live: !!pics[`../assets/land/${w}.jpg`] }))
  const items = $derived<Item[]>([...own.filter(i => i.pic), ...walls.list.filter(w => !own.some(o => 'live/' + o.v === w.id)).map(w => ({ v: 'gh:' + w.id, label: raw(netName(w)), net: w.id, live: w.live })), ...own.filter(i => !i.pic)])
  let page = $state(0), small = $state<Record<string, string>>({})
  const pages = $derived(Math.max(1, Math.ceil(items.length / PAGE)))
  const shown = $derived(items.slice(page * PAGE, (page + 1) * PAGE))
  const focus = () => setTimeout(() => focusFirst('[data-wallpick] [data-default]'), 80)
  onMount(() => { page = Math.max(0, Math.floor(items.findIndex(i => i.v === wall) / PAGE)); focus() })
  $effect(() => {
    for (const i of shown) if (i.net && small[i.net] === undefined) { const id = i.net; small[id] = ''; wallApi.image(id, true).then(u => (small[id] = u)).catch(() => {}) }
  })
  async function choose(i: Item) {
    await setP('wall', i.v)
    if (i.v === 'picture' && !pv('wall_pic')) { closeOv('wallpick'); openOv('picpick') }
  }
  $effect(() => { backHandlers.wallpick = () => closeOv('wallpick'); return () => { delete backHandlers.wallpick } })
  const turn = (d: number) => { page = (page + d + pages) % pages }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="pp lg-scrim" onclick={e => { if (e.target === e.currentTarget) closeOv('wallpick') }}>
  <div class="panel lg" data-ov data-wallpick>
    <header>
      <div class="mark lg-orb"><Icon name="image" size={38} /></div>
      <div class="head">
        <div class="lg-cap">{tr('Background')}</div>
        <h2>{tr('Choose a wallpaper')}</h2>
      </div>
      <button class="btn sm" data-f disabled={walls.looking} onclick={() => look(true)}>{walls.looking ? tr('Looking …') : tr('Look for new ones')}</button>
      <button class="btn sm" data-f onclick={() => closeOv('wallpick')}>{tr('Back')}</button>
    </header>
    <div class="grid">
      {#each shown as i, n (i.v)}
        {@const src = i.pic ?? (i.net ? small[i.net] : '')}
        <button class="it lg-inset" class:on={wall === i.v} data-f data-default={wall === i.v || (n === 0 && !shown.some(x => x.v === wall)) ? '' : undefined} aria-pressed={wall === i.v} onclick={() => choose(i)}>
          {#if src}<img {src} alt="" />{:else if i.icon}<Icon name={i.icon} size={48} sw={1.3} />{/if}
          <span>{i.label}{#if wall === i.v}<Icon name="check" size={20} />{/if}</span>
        </button>
      {/each}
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
  .it { position: relative; min-height: 0; border-radius: 26px; overflow: hidden; display: grid; place-items: center; transition: transform 0.25s var(--ease); }
  .it img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .it span { position: absolute; left: 0; right: 0; bottom: 0; padding: 26px 16px 11px; display: flex; justify-content: center; align-items: center; gap: 8px; background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), transparent); font-size: 1rem; font-weight: 650; white-space: nowrap; overflow: hidden; }
  .it.on { box-shadow: inset 0 0 0 2px var(--ac); }
  .it:focus { outline: none; color: #fff; transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 24px 60px rgba(0, 0, 0, 0.6); z-index: 2; }
  footer { display: flex; justify-content: center; align-items: center; gap: 22px; padding: 0 0 24px; color: var(--dim); }
</style>
