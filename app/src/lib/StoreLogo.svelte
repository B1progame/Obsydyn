<script lang="ts">
  // A store's mark in a "Where to buy" row. It tries the logo the data brings, then the store's own site
  // icon (fetched by the web view when the row shows, and cached by it), and keeps the initial only
  // when none of them loads.
  import { storeIcons } from './storelogo'
  let { store, logo = '', url = '' }: { store: string; logo?: string; url?: string } = $props()
  const list = $derived(storeIcons(store, logo, url))
  let at = $state(0)
  let ok = $state(false)
  $effect(() => { list; at = 0; ok = false })
</script>

<span class="lo" class:ok>
  <b aria-hidden="true">{store.slice(0, 1)}</b>
  {#if list[at]}
    <img src={list[at]} alt="" loading="lazy" onload={() => (ok = true)} onerror={() => { if (at < list.length - 1) at++; else ok = false }} />
  {/if}
</span>

<style>
  .lo { position: relative; width: 44px; height: 44px; display: grid; place-items: center; flex: none; }
  b { position: absolute; inset: 0; display: grid; place-items: center; border-radius: 13px; background: rgba(255, 255, 255, 0.14); color: rgba(255, 255, 255, 0.92); font-size: 1.125rem; font-weight: 750; }
  img { position: absolute; inset: 0; width: 44px; height: 44px; object-fit: contain; border-radius: 12px; background: #0a0c14; padding: 3px; box-sizing: border-box; opacity: 0; transition: opacity 0.2s; }
  .ok img { opacity: 1; }
  .ok b { visibility: hidden; }
</style>
