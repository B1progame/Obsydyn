<!-- Wraps one bubble: slam, loud, gentle, invisible ink, frost, shards that build it, floating,
     a neon rim. It plays when the bubble comes into view; ink and frost
     cover it until tapped or wiped over (and come back after a while). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { BubbleFx } from "./model";
  import { inview } from "./inview";
  import { calm } from "../ui.svelte";
  import { mt } from "../media/medialang";

  let { fx, mine = false, fresh = false, children }: { fx: BubbleFx; mine?: boolean; fresh?: boolean; children: Snippet } = $props();
  let seen = $state(false);
  let asked = $state(false);
  let round = $state(0);
  let shown = $state(false);
  const still = calm();
  const covered = $derived(fx === "ink" || fx === "frost");
  // the frost is painted by a part of its own; until it lies there the text stays invisible
  let iced = $state(false);
  // an old message does not slam again each time the chat is scrolled: only what has just arrived plays by itself
  const playing = $derived(seen && ((fresh && !still) || asked));
  // the bubble in twelve triangles, and where each one flies in from
  const shards: [shape: string, x: number, y: number, turn: number][] = Array.from({ length: 12 }, (_, i) => {
    const col = i >> 1, a = (col * 100) / 6, b = ((col + 1) * 100) / 6, upper = i % 2 === 0;
    return [upper ? `polygon(${a}% 0, ${b + 0.6}% 0, ${a}% 100%)` : `polygon(${b}% 0, ${b}% 100%, ${a - 0.6}% 100%)`, (col - 2.5) * 26 + (upper ? -10 : 10), (upper ? -1 : 1) * (34 + ((i * 7) % 5) * 7), ((i * 67) % 140) - 70];
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reveal() {
    shown = true;
    clearTimeout(timer);
    timer = setTimeout(() => { iced = false; shown = false; }, 8000);
  }
  $effect(() => () => clearTimeout(timer));
  const again = () => { asked = true; round++; };
</script>

<div class="be" class:mine use:inview={() => (seen = true)}>
  {#key round}
    <div class="body {fx}" class:play={playing && !covered} class:hide={covered && !shown && !iced}>
      <div class="inner" aria-hidden={covered && !shown ? "true" : undefined}>{@render children()}</div>
      {#if fx === "ink" && !shown}
        <button type="button" class="ink-cover" aria-label={mt("fx.reveal")} onclick={reveal} onpointermove={(e) => { if (e.pointerType !== "mouse") reveal(); }}></button>
      {:else if fx === "shatter" && playing}
        <span class="shards" aria-hidden="true">{#each shards as [shape, x, y, turn], i (i)}<i style:clip-path={shape} style:--x="{x}px" style:--y="{y}px" style:--r="{turn}deg" style:--d="{(i % 5) * 35}ms"></i>{/each}</span>
      {:else if fx === "neon"}
        <svg class="rim" aria-hidden="true"><rect x="0" y="0" width="100%" height="100%" rx="20" pathLength="100" /></svg>
      {:else if fx === "frost" && !shown}
        {#await import("./Frost.svelte") then f}<f.default onready={() => (iced = true)} ondone={reveal} />{/await}
      {/if}
    </div>
  {/key}
  {#if !covered}<button type="button" class="again" onclick={again}>{mt("fx.replay")}</button>{/if}
</div>

<style>
  .be { display: flex; flex-direction: column; align-items: flex-start; width: 100%; min-width: 0; }
  .be.mine { align-items: flex-end; }
  /* the width limit of a bubble moves to this wrapper: a percentage of a wrapper that shrinks around it would squash it */
  .body { position: relative; max-width: min(78%, 480px); min-width: 0; transform-origin: 20% 100%; }
  .inner :global(.bubble) { max-width: 100%; margin: 0; }
  .mine .body { transform-origin: 80% 100%; }
  .slam.play { animation: slam 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) backwards; }
  .loud.play { animation: loud 1.6s ease-in-out backwards; z-index: 2; }
  .gentle.play { animation: gentle 2.4s var(--ease) backwards; }
  @keyframes slam { 0% { transform: scale(2.4) rotate(-6deg); opacity: 0; } 55% { transform: scale(0.94); opacity: 1; } 70% { transform: scale(1.05) rotate(1deg); } }
  @keyframes loud { 0% { transform: scale(0.6); } 25% { transform: scale(1.35) rotate(-2deg); } 35% { transform: scale(1.35) rotate(2deg); } 45% { transform: scale(1.35) rotate(-2deg); } 55% { transform: scale(1.35) rotate(2deg); } 100% { transform: none; } }
  @keyframes gentle { 0% { transform: scale(0.45); opacity: 0; } 35% { transform: scale(0.55); opacity: 1; } 100% { transform: none; } }
  .frost.hide .inner { opacity: 0; }
  .frost .inner { min-height: 44px; }
  .shatter.play .inner { animation: made 0.3s ease 0.72s backwards; }
  @keyframes made { from { opacity: 0; } }
  .shards { position: absolute; inset: 0; pointer-events: none; animation: gone 0.35s ease 0.82s forwards; }
  .shards i { position: absolute; inset: 0; border-radius: 20px; background: linear-gradient(135deg, var(--panel-3), var(--panel-2) 55%, color-mix(in srgb, var(--accent) 55%, var(--panel-2))); animation: shard 0.75s cubic-bezier(0.2, 0.8, 0.25, 1) var(--d) backwards; }
  .mine .shards i { background: linear-gradient(135deg, color-mix(in srgb, #fff 45%, var(--accent)), var(--accent) 60%); }
  @keyframes shard { from { transform: translate(var(--x), var(--y)) rotate(var(--r)) scale(0.6); opacity: 0; } }
  @keyframes gone { to { opacity: 0; } }
  .float.play { animation: float 2.6s ease-in-out 3; }
  .float .inner :global(.bubble) { box-shadow: 0 10px 18px -8px rgba(0, 0, 0, 0.6); }
  @keyframes float { 30% { transform: translateY(-9px) rotate(-1.2deg); } 70% { transform: translateY(-4px) rotate(1deg); } }
  .neon .inner :global(.bubble) { box-shadow: 0 0 14px -2px var(--accent); }
  .rim { position: absolute; inset: -2px; width: calc(100% + 4px); height: calc(100% + 4px); overflow: visible; pointer-events: none; }
  .rim rect { fill: none; stroke: color-mix(in srgb, #fff 35%, var(--accent)); stroke-width: 2; filter: drop-shadow(0 0 4px var(--accent)) drop-shadow(0 0 9px var(--accent)); }
  .neon.play .rim rect { stroke-dasharray: 100 100; animation: trace 1.6s ease-in-out backwards; }
  @keyframes trace { from { stroke-dashoffset: 100; } }
  .ink .inner { transition: opacity 0.35s var(--ease); }
  .ink.hide .inner { opacity: 0; }
  .ink-cover { position: absolute; inset: 0; width: 100%; border-radius: 20px; touch-action: pan-y; overflow: hidden; background: var(--panel-3); }
  .ink-cover::before, .ink-cover::after { content: ""; position: absolute; inset: -20px; background-image: radial-gradient(circle, #fff 0.8px, transparent 1.4px), radial-gradient(circle, var(--accent) 1px, transparent 1.6px); background-size: 9px 11px, 13px 7px; opacity: 0.55; animation: drift 2.6s linear 8; }
  .ink-cover::after { background-size: 7px 9px, 11px 13px; animation-direction: reverse; opacity: 0.35; }
  @keyframes drift { to { transform: translate(18px, -14px); } }
  .again { display: none; min-height: 32px; padding: 0 6px; font-size: 0.72rem; color: var(--dim); text-decoration: underline; }
  @media (prefers-reduced-motion: reduce) { .body.play, .body.play .inner { animation: none; } .shards { display: none; } .neon .rim rect { animation: none; } .ink-cover::before, .ink-cover::after { animation: none; } .again { display: block; } }
</style>
