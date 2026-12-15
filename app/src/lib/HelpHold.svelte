<script lang="ts">
  // Hold Y (Triangle): a calm glass card with what the buttons do on the screen in front. The actions come from
  // the same data-hint sets the Store's hint line uses, plus the buttons that work everywhere. The symbols are
  // drawn in the style of the controller in your hands.
  import { onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { app } from './state.svelte'
  import { help } from './help.svelte'
  import { glyphSvg } from './glyphs'
  import { tr } from './lang.svelte'

  type Row = { keys: string[]; label: string }
  const STYLE_PS = /054c|dualsense|dualshock|wireless controller|playstation/i
  const SETS: Record<string, [string, string][]> = {
    card: [['a', 'Open'], ['y', 'Wishlist'], ['b', 'Back']],
    pick: [['a', 'Choose'], ['b', 'Back']],
    tabs: [['a', 'Select'], ['lb rb', 'Switch tab'], ['b', 'Back']],
  }
  const TITLES: Record<string, string> = {
    settings: 'Settings', find: 'Search', control: 'Control center', voice: 'Voice search', remap: 'Remap buttons', phone: 'Phone controller', trophies: 'Trophies',
    downloads: 'Downloads', storeitem: 'Store page', storefind: 'Store search', news: 'News', wiki: 'Game wiki', weather: 'Weather', buttons: 'Button helper', bhelper: 'Button helper',
    network: 'Network', bluetooth: 'Bluetooth', launch: 'Starting a game', who: 'Who is playing?', guide: 'Guide', scan: 'Add games',
  }
  const TABNAMES: Record<string, string> = { home: 'Home', store: 'Store', library: 'Library', media: 'Media' }

  let ps = $state(false)
  let title = $state('')
  let rows = $state<Row[]>([])

  const symbol = (id: string) => {
    const m: Record<string, string> = ps
      ? { a: 'cross', b: 'circle', x: 'square', y: 'triangle', lb: 'l1', rb: 'r1', menu: 'options', view: 'create' }
      : { a: 'a', b: 'b', x: 'x', y: 'y', lb: 'lb', rb: 'rb', menu: 'menu', view: 'view' }
    return glyphSvg(ps ? 'ps' : 'xbox', m[id] ?? id, 34)
  }

  function collect() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected && p.buttons.some(b => b.pressed)) ?? [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected)
    ps = !!pad && STYLE_PS.test(pad.id)
    const top = app.ov[app.ov.length - 1]
    title = top ? (TITLES[top] ?? 'This screen') : (TABNAMES[app.tab as string] ?? 'This screen')
    const scope = (top ? [...document.querySelectorAll<HTMLElement>('[data-ov]')].pop() : document.querySelector<HTMLElement>('main')) ?? document.body
    const f = document.activeElement as HTMLElement | null
    const focused = f?.closest<HTMLElement>('[data-hint]')?.dataset.hint
    const kinds = new Set<string>(focused ? [focused] : [])
    for (const el of scope.querySelectorAll<HTMLElement>('[data-hint]')) kinds.add(el.dataset.hint ?? 'pick')
    const out: Row[] = []
    const add = (keys: string[], label: string) => { if (!out.some(r => r.keys.join() === keys.join())) out.push({ keys, label }) }
    const adj = f?.hasAttribute('data-adj')
    add(['a'], f?.hasAttribute('data-f') ? (adj ? 'Change' : 'Choose') : 'Choose')
    for (const k of kinds) for (const [key, label] of SETS[k] ?? []) { if (key === 'a' || key === 'b') continue; add(key.split(' '), key === 'y' && f?.dataset.wished === 'true' ? 'Remove from wishlist' : label) }
    add(['b'], 'Back')
    if (!top && !kinds.has('tabs')) add(['lb', 'rb'], 'Switch tab')
    if (document.querySelector('.kb, .tip')) add(['x'], 'Delete a letter when typing')
    add(['y'], 'Options for what is selected')
    add(['menu'], 'Search')
    out.push({ keys: ['guide'], label: 'Control center' })
    rows = out
  }

  $effect(() => { if (help.show) collect() })
  onMount(() => {
    const off = () => (help.show = false)
    window.addEventListener('blur', off); window.addEventListener('gamepaddisconnected', off)
    return () => { window.removeEventListener('blur', off); window.removeEventListener('gamepaddisconnected', off) }
  })
</script>

{#if help.show}
  <div class="hh" transition:fade={{ duration: 160 }} aria-hidden="true">
    <div class="card lg">
      <div class="cap lg-cap">{tr('What these buttons do')}</div>
      <div class="ttl">{tr(title)}</div>
      <div class="rows">
        {#each rows as r}
          <div class="r">
            <span class="ks">{#each r.keys as k, i}{#if k === 'guide'}<span class="gd">{tr('Guide')}</span>{:else}{#if i}<span class="and">+</span>{/if}<span class="sym">{@html symbol(k)}</span>{/if}{/each}</span>
            <span class="lb">{tr(r.label)}</span>
          </div>
        {/each}
      </div>
      <div class="foot">{tr('Let go of the button to close')}</div>
    </div>
  </div>
{/if}

<style>
  .hh { position: absolute; inset: 0; z-index: 120; display: grid; place-items: center; pointer-events: none; background: radial-gradient(60% 60% at 50% 50%, rgba(4, 5, 9, 0.35), rgba(4, 5, 9, 0.62)); }
  .card { width: 760px; padding: 36px 44px 28px; display: flex; flex-direction: column; gap: 14px; }
  .ttl { font-size: 2.25rem; font-weight: 720; letter-spacing: -0.01em; margin-bottom: 8px; }
  .rows { display: flex; flex-direction: column; gap: 10px; }
  .r { display: grid; grid-template-columns: 170px 1fr; align-items: center; gap: 18px; min-height: 44px; }
  .ks { display: inline-flex; align-items: center; gap: 8px; }
  .sym { display: inline-flex; }
  .and { color: var(--dim); font-size: 0.9375rem; }
  .gd { font-size: 0.8125rem; font-weight: 750; letter-spacing: 0.06em; text-transform: uppercase; padding: 5px 12px; border-radius: 14px; border: 1.5px solid rgba(255, 255, 255, 0.4); background: rgba(255, 255, 255, 0.07); }
  .lb { font-size: 1.25rem; font-weight: 600; }
  .foot { margin-top: 10px; color: var(--dim); font-size: 0.9375rem; }
</style>
