<script lang="ts">
  // A path three ways: typed, picked in the system's file picker (Explorer), or dropped onto the
  // window from Explorer or a file manager. While something is dragged over Obsydyn, the field glows.
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { app } from './state.svelte'
  let { folder = false, title = 'Choose', onpick }: { folder?: boolean; title?: string; onpick: (p: string) => void } = $props()
  let over = $state(false)

  async function browse() {
    const p = await api.pickPath(folder, title).catch(() => null)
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

<div class="pp" class:over>
  <button class="btn" data-f onclick={browse}><Icon name="folder" size={24} />{folder ? 'Choose a folder' : 'Browse'}</button>
  <span class="drop"><Icon name="download" size={20} />{over ? 'Drop it here' : 'Or drag ' + (folder ? 'a folder' : 'the program') + ' onto this window'}</span>
</div>

<style>
  .pp { display: flex; align-items: center; gap: 20px; padding: 10px; margin: -10px; border-radius: 30px; border: 2px dashed transparent; transition: border-color 0.2s, background 0.2s; }
  .pp.over { border-color: var(--ac); background: color-mix(in srgb, var(--ac) 12%, transparent); }
  .drop { display: flex; align-items: center; gap: 10px; color: var(--dim); font-size: 1.0625rem; }
  .over .drop { color: var(--ink); font-weight: 650; }
</style>
