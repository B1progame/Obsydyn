<script lang="ts">
  // Steam Cloud state of a game, read from what Steam keeps on this PC. Nothing for other stores.
  import Icon from './Icon.svelte'
  import { tr } from './lang.svelte'
  import { api } from './api'
  let { id }: { id: string } = $props()
  let text = $state<string | null>(null)
  $effect(() => { const g = id; text = null; if (g.startsWith('steam:')) api.cloudStatus(g).then(v => { if (g === id) text = v }).catch(() => {}) })
</script>

{#if text}<span class="chip" class:warn={text !== 'Cloud saved'}><Icon name="cloud" size={18} />{tr(text)}</span>{/if}

<style>
  .chip { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px 0 10px; border-radius: 17px; font-size: 0.9375rem; font-weight: 600; color: var(--dim); background: rgba(255, 255, 255, 0.08); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18); }
  .chip.warn { color: #ffd9a0; }
</style>
