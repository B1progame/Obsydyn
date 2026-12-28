<!-- One run of a screen effect over the chat: crystal shards, a light beam, the message echoing, stars, fireworks, northern
     lights, snow, confetti, rain on the glass, a comet. It takes no tap away from the chat, ends at the first one and removes itself. Nothing of it is read aloud. -->
<script lang="ts">
  import type { ScreenFx } from "./model";

  let { fx, text = "", ondone }: { fx: ScreenFx; text?: string; ondone: () => void } = $props();
  const ms = { shards: 2600, beam: 2200, echo: 2600, stars: 3000, fireworks: 3600, aurora: 4200, snow: 4500, confetti: 3600, rain: 4500, comet: 3200 };
  // fixed "random" places: the same for everyone, and nothing to compute per frame
  const spread = (i: number, m: number, k: number) => ((i * k + 17) % m) / m;
  const bits = Array.from({ length: 26 }, (_, i) => ({ x: spread(i, 97, 61) * 100, y: spread(i, 89, 37) * 100, d: spread(i, 31, 13) * 0.7, s: 0.6 + spread(i, 23, 7), r: spread(i, 41, 29) * 360 }));
  $effect(() => {
    const t = setTimeout(ondone, ms[fx]), skip = () => ondone();
    addEventListener("pointerdown", skip, true);
    return () => { clearTimeout(t); removeEventListener("pointerdown", skip, true); };
  });
</script>

{#if fx !== "shards" && fx !== "beam" && fx !== "echo" && fx !== "stars"}
  {#await import("./Sky.svelte") then s}<s.default {fx} ms={ms[fx]} />{/await}
{:else}
<div class="fxscreen {fx}" aria-hidden="true">
  {#if fx === "beam"}<i class="light"></i><i class="light two"></i>
  {:else}
    {#each bits as b, i (i)}
      <span style:left="{b.x}%" style:top="{b.y}%" style:--d="{b.d}s" style:--s={b.s} style:--r="{b.r}deg">{fx === "echo" ? text.slice(0, 40) : ""}</span>
    {/each}
  {/if}
</div>
{/if}

<style>
  .fxscreen { position: fixed; inset: 0; z-index: 40; overflow: hidden; pointer-events: none; contain: strict; container-type: size; }
  span { position: absolute; }
  .shards span { top: -10% !important; width: calc(12px * var(--s)); height: calc(26px * var(--s)); clip-path: polygon(50% 0, 100% 34%, 62% 100%, 0 62%); background: linear-gradient(150deg, #fff, var(--accent) 45%, #1a1c27); animation: fall 1.8s cubic-bezier(0.45, 0, 0.9, 0.6) var(--d) both; }
  @keyframes fall { 0% { transform: translateY(0) rotate(var(--r)); opacity: 0; } 12% { opacity: 1; } 100% { transform: translateY(115cqh) rotate(calc(var(--r) + 240deg)); opacity: 0.9; } }
  .light { position: absolute; top: -30%; bottom: -30%; left: 0; width: 34%; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 60%, transparent), rgba(255, 255, 255, 0.55), color-mix(in srgb, var(--accent) 60%, transparent), transparent); animation: sweep 1.7s var(--ease) both; }
  .light.two { width: 14%; animation-delay: 0.3s; }
  @keyframes sweep { from { transform: translateX(-140%) skewX(-18deg); opacity: 0.2; } 50% { opacity: 1; } to { transform: translateX(420%) skewX(-18deg); opacity: 0; } }
  .echo span { max-width: 60%; overflow: hidden; white-space: nowrap; padding: 6px 12px; border-radius: 18px; background: var(--accent); color: var(--accent-ink); font-size: calc(0.9rem * var(--s)); translate: -50% 0; animation: echo 1.9s var(--ease) var(--d) both; }
  @keyframes echo { 0% { transform: scale(0.2); opacity: 0; } 35% { opacity: 0.95; } 100% { transform: scale(1.25) translateY(-40px); opacity: 0; } }
  .stars span { width: calc(18px * var(--s)); height: calc(18px * var(--s)); background: #fff; clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%); animation: twinkle 1.3s ease-in-out calc(var(--d) * 2) both; }
  .stars span:nth-child(3n) { background: var(--accent); }
  @keyframes twinkle { 0% { transform: scale(0) rotate(0); opacity: 0; } 50% { transform: scale(1.3) rotate(45deg); opacity: 1; } 100% { transform: scale(0.2) rotate(90deg); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .fxscreen { display: none; } }
</style>
