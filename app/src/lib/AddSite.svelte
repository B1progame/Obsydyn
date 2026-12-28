<script lang="ts">
  // Adding a site: its address (typed, or on-screen keys), whether it is a game, and a name.
  import TextCaret from './TextCaret.svelte'
  import Keys from './Keys.svelte'
  import Icon from './Icon.svelte'
  import { tr } from './lang.svelte'
  import { addSite, iconOf, type Site } from './web.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { kind: k0, onclose }: { kind: Site['kind']; onclose: () => void } = $props()
  let kind = $state<Site['kind']>('app')
  let url = $state('')
  $effect.pre(() => { kind = k0 })
  $effect(() => { backHandlers.addsite = onclose; setTimeout(() => focusFirst(), 60); return () => { delete backHandlers.addsite } })
  async function save() { if (url.trim() && (await addSite(url, kind))) onclose() }

  // the preview: the same address and name the site will get, and its icon once the address looks complete
  const parsed = $derived.by(() => {
    const t = url.trim()
    if (!t) return null
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t)
      const host = u.hostname.replace(/^www\./, '')
      if (!/^[^.]+(\.[^.]+)*\.[a-z]{2,}$/i.test(host)) return null
      return { href: u.href, host, name: host.split('.')[0].replace(/^./, c => c.toUpperCase()) }
    } catch { return null }
  })
  let icon = $state('')
  let badIcon = $state(false)
  $effect(() => {
    const p = parsed
    icon = ''; badIcon = false
    if (!p) return
    const h = setTimeout(() => (icon = iconOf(p.href)), 700)
    return () => clearTimeout(h)
  })
</script>

<div class="as lg-scrim">
  <div class="panel lg" data-ov>
    <header class="lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name={kind === 'game' ? 'pad' : 'globe'} size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-title">{kind === 'game' ? 'Add a web game' : 'Add a website'}</div>
        <div class="lg-sub">Type the address, or use the keys.</div>
      </div>
      <div class="seg lg-inset quiet">
        <button class="lg-pill sm" class:pri={kind === 'app'} data-f onclick={() => (kind = 'app')}><Icon name="globe" size={20} />Website or app</button>
        <button class="lg-pill sm" class:pri={kind === 'game'} data-f onclick={() => (kind = 'game')}><Icon name="pad" size={20} />Game</button>
      </div>
    </header>
    <div class="lg-field fld lg-rise" style:--i="1"><TextCaret value={url} placeholder={tr('Its address, for example example.com')} /></div>
    <div class="pre lg-inset lg-rise" class:quiet={!parsed} style:--i="2">
      <span class="lg-orb ico">
        {#if parsed && icon && !badIcon}<img src={icon} alt="" referrerpolicy="no-referrer" onerror={() => (badIcon = true)} />
        {:else}<Icon name={kind === 'game' ? 'pad' : 'globe'} size={28} sw={1.5} />{/if}
      </span>
      {#if parsed}
        <span class="pt"><span class="pn">{parsed.name}</span><span class="ph">{parsed.host}</span></span>
        <span class="pk">{kind === 'game' ? 'Game' : 'Website or app'}</span>
      {:else}
        <span class="pt"><span class="pn dim">Your site shows up here</span></span>
      {/if}
    </div>
    <Keys bind:value={url} onenter={save} max={300} />
    <div class="acts">
      <button class="lg-pill sm quiet" data-f onclick={onclose}>Cancel</button>
      <button class="lg-pill pri" data-f data-default={url.trim() ? '' : undefined} onclick={save}><Icon name="plus" size={24} />Add</button>
    </div>
  </div>
</div>

<style>
  .as { z-index: 70; }
  .panel { width: 1220px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 40px 48px 34px; display: flex; flex-direction: column; gap: 22px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
  .seg { display: flex; gap: 6px; padding: 7px; border-radius: 999px; }
  .seg .lg-pill { height: 50px; padding: 0 24px; }
  .seg .lg-pill:not(.pri):not(:focus) { background: transparent; box-shadow: none; color: var(--dim); }
  .fld { min-height: 104px; padding: 0 44px; border-radius: 52px; font-size: 2rem; font-weight: 560; letter-spacing: -0.015em; word-break: break-all; }
  .pre { display: flex; align-items: center; gap: 20px; height: 88px; padding: 0 28px 0 16px; border-radius: 44px; transition: background 0.3s; }
  .ico { --s: 56px; overflow: hidden; }
  .ico img { width: 32px; height: 32px; object-fit: contain; border-radius: 8px; }
  .pt { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 16px; }
  .pn { font-size: 1.5rem; font-weight: 660; letter-spacing: -0.015em; white-space: nowrap; }
  .pn.dim { color: var(--dim); font-weight: 560; font-size: 1.1875rem; }
  .ph { color: var(--dim); font-size: 1.1875rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pk { color: var(--dim); font-size: 0.9375rem; font-weight: 640; padding: 6px 16px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); white-space: nowrap; }
  .acts { display: flex; align-items: center; justify-content: flex-end; gap: 14px; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
</style>
