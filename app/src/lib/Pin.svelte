<script lang="ts">
  import Icon from './Icon.svelte'
  let { title, onsubmit, oncancel, length = 4 }: { title: string; onsubmit: (pin: string) => void; oncancel: () => void; length?: number } = $props()
  let pin = $state('')
  let shake = $state(false)
  function press(d: string) {
    if (pin.length >= length) return
    pin += d
    if (pin.length === length) { const p = pin; setTimeout(() => { onsubmit(p); pin = '' }, 120) }
  }
  export function wrong() { shake = true; pin = ''; setTimeout(() => (shake = false), 450) }
</script>

<div class="pin">
  <div class="h2">{title}</div>
  <div class="dots" class:shake>{#each Array(length) as _, i}<i class:on={i < pin.length}></i>{/each}</div>
  <div class="pad">
    {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d}<button class="k plain" data-f data-default={d === '5' ? '' : undefined} onclick={() => press(d)}>{d}</button>{/each}
    <button class="k plain" data-f onclick={oncancel} aria-label="Cancel"><Icon name="x" size={26} /></button>
    <button class="k plain" data-f onclick={() => press('0')}>0</button>
    <button class="k plain" data-f onclick={() => (pin = pin.slice(0, -1))} aria-label="Delete"><Icon name="left" size={26} /></button>
  </div>
</div>

<style>
  .pin { display: flex; flex-direction: column; align-items: center; gap: 26px; }
  .dots { display: flex; gap: 18px; }
  .dots i { width: 22px; height: 22px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.5); transition: background 0.2s; }
  .dots i.on { background: #fff; }
  .shake { animation: sh 0.4s; }
  @keyframes sh { 20%, 60% { transform: translateX(-12px); } 40%, 80% { transform: translateX(12px); } }
  .pad { display: grid; grid-template-columns: repeat(3, 96px); gap: 14px; }
  .k { width: 96px; height: 80px; border-radius: 24px; font-size: 1.9rem; font-weight: 600; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); border: 1px solid var(--line); }
  .k:focus { background: #fff; color: #0a0c14; transform: scale(1.08); }
</style>
