<script lang="ts">
  // A path three ways: typed, picked in Obsydyn's file browser (which also offers the system's picker),
  // or dropped onto the window from Explorer or a file manager. While something is dragged over Obsydyn, the field glows.
  import Icon from './Icon.svelte'
  import { browseFor } from './picker.svelte'
  import { app } from './state.svelte'
  let { folder = false, title = 'Choose', zone = false, onpick }: { folder?: boolean; title?: string; zone?: boolean; onpick: (p: string) => void } = $props()
  let over = $state(false)

  async function browse() {
    const p = await browseFor(folder, title)
    if (p) onpick(p)
  }

  $effect(() => {
    if (!app.native) return
    let un = () => {}
    import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview().onDragDropEvent(e => {
        const t = e.payload.type
        if (t === 'enter' || t === 'over') over = true
        else if (t === 'leave') over = false
        else if (t === 'drop') { over = false; const p = e.payload.paths?.[0]; if (p) onpick(p) }
      })).then(u => (un = u)).catch(() => {})
    return () => un()
  })
</script>

{#if zone}
  <div class="zone lg-inset lg-rise" class:over style:--i="2">
    <span class="lg-orb"><Icon name={over ? 'download' : folder ? 'folder' : 'wrench'} size={30} sw={1.5} /></span>
    <span class="zt">
      <span class="z1">{over ? 'Drop it here' : folder ? 'Drag a folder onto this window' : 'Drag the program onto this window'}</span>
      <span class="z2">Or look for it yourself in the file picker.</span>
    </span>
    <button class="lg-pill pri sm" data-f data-default onclick={browse}><Icon name="folder" size={22} />{folder ? 'Choose a folder' : 'Browse'}</button>
  </div>
{:else}
  <div class="pp" class:over>
    <button class="btn" data-f onclick={browse}><Icon name="folder" size={24} />{folder ? 'Choose a folder' : 'Browse'}</button>
    <span class="drop"><Icon name="download" size={20} />{over ? 'Drop it here' : 'Or drag ' + (folder ? 'a folder' : 'the program') + ' onto this window'}</span>
  </div>
{/if}

<style>
  .zone { display: flex; align-items: center; gap: 26px; padding: 26px 30px; transition: box-shadow 0.3s var(--ease), transform 0.3s var(--ease), background 0.3s; }
  .zone .lg-orb { --s: 72px; transition: transform 0.4s var(--spring); }
  .zt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .z1 { font-size: 1.375rem; font-weight: 640; letter-spacing: -0.01em; }
  .z2 { font-size: 1.0625rem; color: var(--dim); }
  .zone.over { transform: scale(1.015); background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 30%, rgba(255, 255, 255, 0.1)), color-mix(in srgb, var(--ac) 12%, rgba(255, 255, 255, 0.03))); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 0 2px color-mix(in srgb, var(--ac) 70%, #fff), 0 0 56px color-mix(in srgb, var(--ac) 50%, transparent); }
  .zone.over .lg-orb { transform: translateY(-4px) scale(1.08); }
  .pp { display: flex; align-items: center; gap: 20px; padding: 10px; margin: -10px; border-radius: 30px; transition: background 0.2s; }
  .pp.over { background: color-mix(in srgb, var(--ac) 14%, transparent); box-shadow: 0 0 0 2px var(--ac); }
  .drop { display: flex; align-items: center; gap: 10px; color: var(--dim); font-size: 1.0625rem; }
  .over .drop { color: var(--ink); font-weight: 650; }
</style>
