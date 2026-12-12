<script lang="ts">
  // The setup's room: the app darkened and softened, with slow aurora light in the colours of the logo and the chosen theme.
</script>

<div class="scene" aria-hidden="true"><i class="a"></i><i class="b"></i><i class="c"></i><i class="v"></i></div>

<style>
  .scene { position: absolute; inset: 0; overflow: hidden; background: linear-gradient(180deg, #080a14, #04050a); animation: sc-in 0.7s var(--ease); }
  .scene i { position: absolute; border-radius: 50%; will-change: transform; }
  .a { width: 1300px; height: 1300px; left: -420px; top: -640px; background: radial-gradient(circle, color-mix(in srgb, var(--ac) 34%, transparent), transparent 66%); animation: sc-a 46s ease-in-out infinite alternate; }
  .b { width: 1200px; height: 1200px; right: -460px; bottom: -640px; background: radial-gradient(circle, color-mix(in srgb, var(--ac2) 26%, transparent), transparent 66%); animation: sc-b 58s ease-in-out infinite alternate; }
  .c { width: 760px; height: 760px; left: 46%; top: 54%; background: radial-gradient(circle, rgba(40, 182, 234, 0.12), transparent 68%); animation: sc-c 70s ease-in-out infinite alternate; }
  .v { inset: 0; border-radius: 0; background: radial-gradient(120% 100% at 50% 40%, transparent 45%, rgba(2, 3, 6, 0.6)); }
  @keyframes sc-in { from { opacity: 0; } }
  @keyframes sc-a { to { transform: translate(220px, 160px) scale(1.12); } }
  @keyframes sc-b { to { transform: translate(-260px, -120px) scale(1.1); } }
  @keyframes sc-c { to { transform: translate(-380px, -200px) scale(1.25); } }
  @media (prefers-reduced-motion: reduce) { .scene, .scene i { animation: none; } }
</style>
