<script lang="ts">
  // Plays the Remotion-rendered clip if it exists, otherwise a code animation with the same timing.
  import { onMount } from 'svelte'
  let { mode, ondone }: { mode: 'calm' | 'fast'; ondone: () => void } = $props()
  let fallback = $state(false)
  let out = $state(false)
  // a big screen (1440p, 4K TV) gets the sharper 1440p clip and scales it up smoothly; 4K itself
  // stuttered where the video is decoded without the graphics card (often on Linux)
  const big = typeof window !== 'undefined' && Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) > 2000
  const dur = $derived(mode === 'calm' ? 4000 : 2000)
  let timer: ReturnType<typeof setTimeout>
  function finish() { if (out) return; out = true; setTimeout(ondone, 450) }
  onMount(() => { timer = setTimeout(() => { if (fallback) finish() }, dur); return () => clearTimeout(timer) })
  $effect(() => { if (fallback) { clearTimeout(timer); timer = setTimeout(finish, dur) } })
  function skip() { finish() }
</script>

<button class="su" class:out data-mode={mode} onclick={skip} aria-label="Skip">
  {#if !fallback}
    <video autoplay muted playsinline src="/anim/startup-{mode}{big ? '-1440' : ''}.mp4" onended={finish} onerror={() => (fallback = true)}></video>
  {:else}
    <div class="mark" style:--d="{dur}ms">
      <svg viewBox="0 0 120 120" width="190" height="190">
        <defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cdd9ff"/><stop offset="1" stop-color="#6f86ff"/></linearGradient></defs>
        <path class="f1" d="M60 8 100 44 60 112 20 44z" fill="none" stroke="url(#sg)" stroke-width="2.4" stroke-linejoin="round"/>
        <path class="f2" d="M20 44h80M60 8 44 44l16 68 16-68z" fill="none" stroke="url(#sg)" stroke-width="1.4" stroke-linejoin="round" opacity=".7"/>
        <path class="f3" d="M60 8 100 44H20z" fill="url(#sg)" opacity=".38"/>
      </svg>
      <div class="word">OBSYDYN</div>
      <i class="glow"></i>
    </div>
  {/if}
</button>

<style>
  .su { position: absolute; inset: 0; z-index: 200; background: #05060a; display: grid; place-items: center; border: 0; cursor: default; transition: opacity 0.45s; }
  .su.out { opacity: 0; pointer-events: none; }
  video { width: 100%; height: 100%; object-fit: cover; }
  .mark { position: relative; display: flex; flex-direction: column; align-items: center; gap: 34px; }
  svg path { stroke-dasharray: 520; stroke-dashoffset: 520; animation: draw calc(var(--d) * 0.55) var(--ease) forwards; }
  svg .f3 { stroke: none; stroke-dasharray: none; stroke-dashoffset: 0; opacity: 0; animation: fill calc(var(--d) * 0.4) calc(var(--d) * 0.35) ease forwards; }
  svg .f2 { animation-delay: calc(var(--d) * 0.08); }
  @keyframes draw { to { stroke-dashoffset: 0; } }
  @keyframes fill { to { opacity: 0.38; } }
  .word { font-size: 2.4rem; font-weight: 700; letter-spacing: 0.7em; padding-left: 0.7em; opacity: 0; transform: translateY(10px); animation: wd calc(var(--d) * 0.35) calc(var(--d) * 0.4) var(--ease) forwards; background: linear-gradient(90deg, #cdd9ff, #6f86ff); -webkit-background-clip: text; background-clip: text; color: transparent; }
  @keyframes wd { to { opacity: 1; transform: none; } }
  .glow { position: absolute; width: 700px; height: 700px; top: -250px; border-radius: 50%; background: radial-gradient(#6f86ff44, transparent 65%); opacity: 0; animation: gl calc(var(--d) * 0.8) ease forwards; z-index: -1; }
  @keyframes gl { 40% { opacity: 1; } to { opacity: 0.6; } }
</style>
