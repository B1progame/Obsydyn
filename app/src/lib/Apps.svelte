<script lang="ts">
  import Icon from './Icon.svelte'
  import { closeOv, app } from './state.svelte'
  import { setTab, backHandlers } from './nav'
  import type { TabId } from './types'
  const APPS: { id: TabId; name: string; sub: string; icon: string; a: string; b: string }[] = [
    { id: 'minecraft', name: 'Minecraft', sub: 'Java and Bedrock, worlds, launchers', icon: 'cube', a: '#35511a', b: '#a3e635' },
    { id: 'modrinth', name: 'Modrinth', sub: 'Mods, modpacks, shaders', icon: 'box', a: '#0a3d52', b: '#2dd4bf' },
    { id: 'emulation', name: 'Emulation', sub: 'Your games on every system', icon: 'chip', a: '#2b1b66', b: '#8b5cf6' },
    { id: 'media', name: 'Media', sub: 'Streaming and players', icon: 'media', a: '#5a1d0a', b: '#fb923c' },
    { id: 'captures', name: 'Captures', sub: 'Screenshots and clips, per profile', icon: 'eye', a: '#4a1747', b: '#f472b6' },
    { id: 'store', name: 'Store', sub: 'Deals across all stores', icon: 'bag', a: '#1e3a5f', b: '#60a5fa' },
  ]
  function go(id: TabId) { closeOv('apps'); setTab(id) }
  $effect(() => { backHandlers.apps = () => closeOv('apps'); return () => { delete backHandlers.apps } })
</script>

<div class="ap" data-ov>
  <div class="h1">Apps</div>
  <div class="row">
    {#each APPS as x, i (x.id)}
      <button class="app plain" data-f data-default={i === 0 ? '' : undefined} onclick={() => go(x.id)} style="--a:{x.a};--b:{x.b}">
        <span class="ic"><Icon name={x.icon} size={64} sw={1.3} /></span>
        <span class="nm">{x.name}</span><span class="sb">{x.sub}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .ap { position: absolute; inset: 0; z-index: 58; background: rgba(4, 5, 9, 0.8); backdrop-filter: blur(40px); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 56px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .h1 { font-size: 3rem; }
  .row { display: flex; gap: 24px; }
  .app { width: 250px; height: 380px; border-radius: 40px; padding: 28px; display: flex; flex-direction: column; justify-content: flex-end; gap: 10px; text-align: left; position: relative; overflow: hidden; background: linear-gradient(160deg, var(--a), #05060a 85%); border: 1px solid var(--line); }
  .ic { position: absolute; top: 28px; left: 28px; width: 110px; height: 110px; border-radius: 32px; display: grid; place-items: center; background: linear-gradient(140deg, var(--b), var(--a)); color: #fff; box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4); }
  .nm { font-size: 1.75rem; font-weight: 700; } .sb { font-size: 1.0625rem; color: var(--dim); line-height: 1.35; }
  .app:focus { transform: translateY(-10px) scale(1.06); box-shadow: 0 0 0 4px #fff, 0 0 0 10px rgba(255, 255, 255, 0.14), 0 40px 80px rgba(0, 0, 0, 0.6), 0 0 90px color-mix(in srgb, var(--b) 35%, transparent); }
</style>
