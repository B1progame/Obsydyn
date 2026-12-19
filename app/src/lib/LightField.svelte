<script lang="ts">
  // Soft light behind the main tabs: three large fields of colour that drift very slowly, in the accent colour or
  // the colours of the game in focus. Plain gradients moved with transform and opacity only: no blur filter, no
  // particles, so it costs next to nothing. Stays still while a game runs, with reduced motion and with low effects.
  let { tab, a, b, c, still = false }: { tab: string; a: string; b: string; c: string; still?: boolean } = $props()
</script>

<div class="lf" class:still data-tab={tab} aria-hidden="true" style:--a={a} style:--b={b} style:--c={c}>
  <i class="f1"></i><i class="f2"></i><i class="f3"></i>
</div>

<style>
  .lf { position: absolute; inset: 0; overflow: hidden; pointer-events: none; contain: strict; }
  i { position: absolute; width: 1500px; height: 1100px; border-radius: 50%; will-change: transform, opacity; transition: background 1.6s ease; }
  /* low, even strength: light text stays far above 4.5:1 on any of these */
  .f1 { left: -380px; top: -300px; background: radial-gradient(closest-side, color-mix(in srgb, var(--a) 30%, transparent), transparent); animation: d1 70s ease-in-out infinite alternate; }
  .f2 { right: -460px; bottom: -420px; background: radial-gradient(closest-side, color-mix(in srgb, var(--b) 26%, transparent), transparent); animation: d2 86s ease-in-out infinite alternate; }
  .f3 { left: 520px; top: 380px; width: 1100px; height: 800px; background: radial-gradient(closest-side, color-mix(in srgb, var(--c) 16%, transparent), transparent); animation: d3 104s ease-in-out infinite alternate; }
  /* each tab has its own arrangement */
  [data-tab='media'] .f1 { left: 700px; top: -420px; } [data-tab='media'] .f2 { right: -300px; bottom: -480px; } [data-tab='media'] .f3 { left: -300px; top: 420px; }
  [data-tab='store'] .f1 { left: -500px; top: 200px; } [data-tab='store'] .f2 { right: -200px; top: -460px; bottom: auto; } [data-tab='store'] .f3 { left: 760px; top: 520px; }
  @keyframes d1 { from { transform: translate3d(0, 0, 0) scale(1); opacity: 0.85; } to { transform: translate3d(220px, 140px, 0) scale(1.12); opacity: 1; } }
  @keyframes d2 { from { transform: translate3d(0, 0, 0) scale(1.08); opacity: 1; } to { transform: translate3d(-240px, -120px, 0) scale(0.94); opacity: 0.8; } }
  @keyframes d3 { from { transform: translate3d(0, 0, 0); opacity: 0.7; } to { transform: translate3d(180px, -160px, 0) scale(1.15); opacity: 1; } }
  .still i { animation: none; }
  :global([data-motion='reduced']) i, :global([data-fx='low']) i { animation: none; }
</style>
