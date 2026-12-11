<script lang="ts">
  // Adding a site: its address (typed, or on-screen keys), whether it is a game, and a name.
  import TextCaret from './TextCaret.svelte'
  import Keys from './Keys.svelte'
  import Icon from './Icon.svelte'
  import { addSite, type Site } from './web.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { kind: k0, onclose }: { kind: Site['kind']; onclose: () => void } = $props()
  let kind = $state<Site['kind']>('app')
  let url = $state('')
  $effect.pre(() => { kind = k0 })
  $effect(() => { backHandlers.addsite = onclose; setTimeout(() => focusFirst(), 60); return () => { delete backHandlers.addsite } })
  async function save() { if (url.trim() && (await addSite(url, kind))) onclose() }
</script>

<div class="as" data-ov>
  <div class="panel glass">
    <div class="h2">{kind === 'game' ? 'Add a web game' : 'Add a website'}</div>
    <div class="field"><TextCaret value={url} placeholder="Its address, for example example.com" /></div>
    <Keys bind:value={url} onenter={save} max={300} />
    <div class="row">
      <button class="chip plain" class:on={kind === 'app'} data-f onclick={() => (kind = 'app')}><Icon name="globe" size={20} />Website or app</button>
      <button class="chip plain" class:on={kind === 'game'} data-f onclick={() => (kind = 'game')}><Icon name="pad" size={20} />Game</button>
      <span class="sp"></span>
      <button class="btn" data-f onclick={onclose}>Cancel</button>
      <button class="btn primary" data-f onclick={save}>Add</button>
    </div>
  </div>
</div>

<style>
  .as { position: absolute; inset: 0; z-index: 70; background: rgba(4, 5, 9, 0.72); backdrop-filter: blur(24px); display: grid; place-items: center; }
  .panel { width: 1180px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 20px; }
  .field { min-height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 14px 30px; font-size: 1.375rem; word-break: break-all; }
  .row { display: flex; align-items: center; gap: 12px; }
  .sp { flex: 1; }
</style>
