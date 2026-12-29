<script lang="ts">
  import Icon from './Icon.svelte'
  import { app } from './state.svelte'
  import { tr } from './lang.svelte'
  import { pinKey } from './pinkey'
  let { title, onsubmit, oncancel, length = 4, note = '' }: { title: string; onsubmit: (pin: string) => void; oncancel: () => void; length?: number; note?: string } = $props()
  let pin = $state('')
  let shake = $state(false)
  function press(d: string) {
    if (pin.length >= length) return
    pin += d
    if (pin.length === length) { const p = pin; setTimeout(() => { onsubmit(p); pin = '' }, 120) }
  }
  // The keyboard types it as well: the digits of the top row and of the number pad, Backspace takes one back. This
  // listens before everything else, or a digit would also open the search and Backspace would leave the page.
  let byKeys = false
  let hit = $state('')
  let hitT: ReturnType<typeof setTimeout> | undefined
  function typed(e: KeyboardEvent) {
    const t = e.target
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return
    const k = pinKey(e, pin.length > 0, byKeys)
    if (k === null) { if (e.key.startsWith('Arrow') || e.key === 'Tab') byKeys = false; return }
    e.preventDefault(); e.stopImmediatePropagation()
    app.input = 'kbd'
    if (k === 'eat' || e.repeat && k !== 'back') return
    byKeys = true
    if (k === 'back') { pin = pin.slice(0, -1); return }
    press(k); hit = k
    clearTimeout(hitT); hitT = setTimeout(() => (hit = ''), 140)
  }
  export function wrong() { shake = true; pin = ''; setTimeout(() => (shake = false), 450) }
</script>

<svelte:window onkeydowncapture={typed} />

<div class="pin" role="group" aria-label={title}>
  <div class="h2">{title}</div>
  <div class="dots" class:shake role="img" aria-label="{pin.length} of {length} digits">{#each Array(length) as _, i}<i class:on={i < pin.length}></i>{/each}</div>
  <div class="note" role="alert" aria-live="assertive">{note}</div>
  <div class="pad">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d}<button class="k lg-pill" class:hit={hit === d} data-f data-default={d === '5' ? '' : undefined} onclick={() => press(d)}>{d}</button>{/each}
    <button class="k lg-pill" data-f onclick={oncancel} aria-label="Cancel"><Icon name="x" size={26} /></button>
    <button class="k lg-pill" class:hit={hit === '0'} data-f onclick={() => press('0')}>0</button>
    <button class="k lg-pill" data-f onclick={() => (pin = pin.slice(0, -1))} aria-label="Delete"><Icon name="left" size={26} /></button>
  </div>
  {#if app.input !== 'pad'}<div class="tip">{tr('You can also type the digits on the keyboard.')}</div>{/if}
</div>

<style>
  .pin { display: flex; flex-direction: column; align-items: center; gap: 26px; }
  .dots { display: flex; gap: 18px; }
  .dots i { width: 22px; height: 22px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.55); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3); transition: background 0.2s; }
  .dots i.on { background: #fff; box-shadow: 0 0 14px color-mix(in srgb, var(--ac) 60%, transparent); }
  .note { min-height: 1.4em; margin-top: -10px; font-size: 1.125rem; color: var(--warn, #ffb454); text-align: center; }
  .shake { animation: sh 0.4s; }
  @keyframes sh { 20%, 60% { transform: translateX(-12px); } 40%, 80% { transform: translateX(12px); } }
  .pad { display: grid; grid-template-columns: repeat(3, 96px); gap: 14px; }
  .tip { font-size: 1rem; color: var(--dim); }
  .k.hit { transform: scale(0.94); background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 60%, rgba(255, 255, 255, 0.4)), color-mix(in srgb, var(--ac) 40%, rgba(255, 255, 255, 0.15))); }
  .k { width: 96px; height: 80px; padding: 0; border-radius: 28px; font-size: 1.9rem; font-weight: 600; }
</style>
