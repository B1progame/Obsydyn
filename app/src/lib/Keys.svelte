<script lang="ts">
  // Universal on-screen keyboard for controllers. Hidden while a physical keyboard is in use,
  // which types into the same value. A chip brings it back for mouse or touch use.
  import Icon from './Icon.svelte'
  import { app } from './state.svelte'
  import { onMount } from 'svelte'
  let { value = $bindable(''), onenter, max = 40 }: { value?: string; onenter?: () => void; max?: number } = $props()

  const LAYERS: Record<string, string[]> = {
    abc: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    sym: ['1234567890', '@#$%&*()-_', '!?.,:;"\'/+', '=<>[]{}~^|'],
  }
  // letters of the app's language that are not on the plain layout (none in English)
  const ACCENTS: Record<string, string> = { de: 'äöüß', fr: 'éèàçùê', es: 'ñáéíóú', it: 'àèéìòù', pt: 'ãõçáéê', pl: 'ąćęłńóśźż' }
  const accents = $derived(ACCENTS[app.lang] ?? '')
  let layer = $state<'abc' | 'sym'>('abc')
  let shift = $state(false)
  let shown = $state(false)
  const visible = $derived(app.input === 'pad' || shown)
  const rows = $derived(LAYERS[layer])
  const ch = (c: string) => (shift && layer === 'abc' && c !== 'ß' ? c.toUpperCase() : c)
  const add = (c: string) => { if (value.length < max) { value += ch(c); if (shift) shift = false } }
  const del = () => (value = value.slice(0, -1))

  onMount(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return // Ctrl+V arrives as a paste event
      if (e.key === 'Backspace') { del(); e.stopPropagation(); e.preventDefault() }
      // Enter on a focused button (a search result) presses that button; anywhere else it is OK
      else if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest?.('.kb') && !(e.target instanceof HTMLButtonElement)) { onenter?.(); e.stopPropagation(); e.preventDefault() }
      else if (e.key.length === 1) { if (value.length < max) value += e.key; e.stopPropagation(); e.preventDefault() }
    }
    // paste works too, for long codes like an API key
    const paste = (e: ClipboardEvent) => { const t = (e.clipboardData?.getData('text') ?? '').trim(); if (t) { value = (value + t).slice(0, max); e.preventDefault() } }
    window.addEventListener('paste', paste)
    const x = () => del()
    window.addEventListener('keydown', h, true)
    window.addEventListener('obs-pad-x', x)
    return () => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', h, true); window.removeEventListener('obs-pad-x', x) }
  })
</script>

{#if visible}
  <div class="kb glass">
    {#each rows as r}
      {#if r}<div class="r">{#each r.split('') as c}<button class="k plain" data-f onclick={() => add(c)}>{ch(c)}</button>{/each}</div>{/if}
    {/each}
    <div class="r">
      <button class="k mod plain" class:on={shift} data-f onclick={() => (shift = !shift)} aria-label="Shift"><Icon name="up" size={24} /></button>
      <button class="k mod plain" data-f onclick={() => (layer = layer === 'abc' ? 'sym' : 'abc')}>{layer === 'abc' ? '123 #+' : 'ABC'}</button>
      {#each accents.split('') as c}<button class="k plain" data-f onclick={() => add(c)}>{ch(c)}</button>{/each}
      <button class="k space plain" data-f onclick={() => add(' ')}>space</button>
      <button class="k mod plain" data-f onclick={del} aria-label="Delete"><Icon name="left" size={24} /></button>
      <button class="k go plain" data-f onclick={() => onenter?.()}>OK</button>
    </div>
    <div class="hint"><b>X</b> delete · <b>A</b> type · <b>B</b> back</div>
  </div>
{:else}
  <div class="tip">
    <span>Type with your keyboard.</span>
    <button class="chip plain" data-f onclick={() => (shown = true)}>Show on-screen keyboard</button>
  </div>
{/if}

<style>
  .kb { display: flex; flex-direction: column; gap: 10px; align-items: center; padding: 22px 26px 16px; border-radius: 36px; }
  .r { display: flex; gap: 8px; }
  .k { min-width: 68px; height: 68px; padding: 0 12px; border-radius: 20px; font-size: 1.5rem; font-weight: 600; background: rgba(255, 255, 255, 0.09); border: 1px solid var(--line); display: grid; place-items: center; }
  .k.mod { background: rgba(255, 255, 255, 0.16); font-size: 1.0625rem; min-width: 96px; }
  .k.mod.on { background: #fff; color: #0a0c14; }
  .k.space { min-width: 240px; font-size: 1.0625rem; color: var(--dim); }
  .k.go { background: var(--ac); color: #0a0c14; min-width: 96px; }
  .k:focus { background: #fff; color: #0a0c14; transform: scale(1.12); z-index: 2; }
  .hint { font-size: 0.9375rem; color: var(--dim); margin-top: 4px; } .hint b { color: var(--ink); }
  .tip { display: flex; align-items: center; gap: 18px; font-size: 1.1875rem; color: var(--dim); }
</style>
