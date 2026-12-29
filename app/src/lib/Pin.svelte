<script lang="ts">
  import Icon from './Icon.svelte'
  let { title, onsubmit, oncancel, length = 4, note = '' }: { title: string; onsubmit: (pin: string) => void; oncancel: () => void; length?: number; note?: string } = $props()
  let pin = $state('')
  let shake = $state(false)
  function press(d: string) {
    if (pin.length >= length) return
    pin += d
    if (pin.length === length) { const p = pin; setTimeout(() => { onsubmit(p); pin = '' }, 120) }
  }
  // digits can be typed on a keyboard as well
  function typed(e: KeyboardEvent) { if (/^[0-9]$/.test(e.key) && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); press(e.key) } }
  export function wrong() { shake = true; pin = ''; setTimeout(() => (shake = false), 450) }
</script>

<svelte:window onkeydown={typed} />

<div class="pin" role="group" aria-label={title}>
  <div class="h2">{title}</div>
  <div class="dots" class:shake role="img" aria-label="{pin.length} of {length} digits">{#each Array(length) as _, i}<i class:on={i < pin.length}></i>{/each}</div>
  <div class="note" role="alert" aria-live="assertive">{note}</div>
  <div class="pad">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d}<button class="k lg-pill" data-f data-default={d === '5' ? '' : undefined} onclick={() => press(d)}>{d}</button>{/each}
    <button class="k lg-pill" data-f onclick={oncancel} aria-label="Cancel"><Icon name="x" size={26} /></button>
    <button class="k lg-pill" data-f onclick={() => press('0')}>0</button>
    <button class="k lg-pill" data-f onclick={() => (pin = pin.slice(0, -1))} aria-label="Delete"><Icon name="left" size={26} /></button>
  </div>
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
  .k { width: 96px; height: 80px; padding: 0; border-radius: 28px; font-size: 1.9rem; font-weight: 600; }
</style>
