<script lang="ts">
  // The headline of the last scene: a short digital glitch (slices that shift, a slight red and blue offset) under
  // 700 ms, then perfectly still. Reduced motion: a plain fade. The text is real text, so it stays readable and selectable.
  let { text, still = false }: { text: string; still?: boolean } = $props()
</script>

<h2 class="gl" class:still aria-label={text}>
  <span class="base">{text}</span>
  {#if !still}<span class="gh r" aria-hidden="true">{text}</span><span class="gh b" aria-hidden="true">{text}</span>{/if}
</h2>

<style>
  .gl { position: relative; display: inline-block; font-size: 104px; font-weight: 800; letter-spacing: -0.04em; line-height: 1.05; text-align: center; max-width: 100%; text-wrap: balance; margin: 0; }
  .base { display: block; animation: gl-base 680ms steps(1, end) both; }
  .gl.still .base { animation: gl-fade 400ms ease both; }
  .gh { position: absolute; inset: 0; display: block; pointer-events: none; opacity: 0; mix-blend-mode: screen; }
  .gh.r { color: #ff3d5a; animation: gl-r 640ms steps(1, end) both; }
  .gh.b { color: #3dc8ff; animation: gl-b 640ms steps(1, end) both; }
  @keyframes gl-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes gl-base {
    0% { opacity: 0; clip-path: inset(0 0 100% 0); }
    12% { opacity: 1; clip-path: inset(0 0 60% 0); transform: translate3d(-10px, 0, 0); }
    26% { clip-path: inset(30% 0 20% 0); transform: translate3d(8px, 0, 0); }
    40% { clip-path: inset(0 0 0 0); transform: translate3d(-5px, 0, 0); }
    56% { clip-path: inset(55% 0 0 0); transform: translate3d(6px, 0, 0); }
    70% { clip-path: inset(0 0 0 0); transform: translate3d(-2px, 0, 0); }
    100% { opacity: 1; clip-path: inset(0 0 0 0); transform: none; }
  }
  @keyframes gl-r {
    0% { opacity: 0; } 12% { opacity: 0.9; clip-path: inset(10% 0 55% 0); transform: translate3d(9px, 0, 0); }
    30% { opacity: 0.9; clip-path: inset(50% 0 18% 0); transform: translate3d(-12px, 0, 0); }
    52% { opacity: 0.8; clip-path: inset(25% 0 40% 0); transform: translate3d(7px, 0, 0); }
    74% { opacity: 0.6; clip-path: inset(0 0 0 0); transform: translate3d(3px, 0, 0); } 100% { opacity: 0; transform: none; }
  }
  @keyframes gl-b {
    0% { opacity: 0; } 14% { opacity: 0.9; clip-path: inset(40% 0 25% 0); transform: translate3d(-9px, 0, 0); }
    34% { opacity: 0.9; clip-path: inset(5% 0 62% 0); transform: translate3d(11px, 0, 0); }
    56% { opacity: 0.8; clip-path: inset(60% 0 5% 0); transform: translate3d(-6px, 0, 0); }
    76% { opacity: 0.6; clip-path: inset(0 0 0 0); transform: translate3d(-3px, 0, 0); } 100% { opacity: 0; transform: none; }
  }
  @media (prefers-reduced-motion: reduce) { .base { animation: gl-fade 400ms ease both; } .gh { display: none; } }
</style>
