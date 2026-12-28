<!-- A message text with its effects. It moves a few times when it comes into view and then rests; only transform
     and opacity move. A screen reader gets the plain text; with less motion asked for, everything stands still and a
     button plays it once. -->
<script lang="ts">
  import { graphemes, isStyle, runs, MAX_MOVING, type Range } from "./model";
  import { inview } from "./inview";
  import { calm } from "../ui.svelte";
  import { mt } from "../media/medialang";

  let { text, ranges = [], replay = true }: { text: string; ranges?: Range[]; replay?: boolean } = $props();
  const parts = $derived(runs(text, ranges));
  const movers = $derived(parts.some((p) => p.fx.some((f) => !isStyle(f) && f !== "big" && f !== "small")) || parts.some((p) => p.fx.includes("big") || p.fx.includes("small")));
  const animate = $derived(parts.reduce((n, p) => n + (p.fx.some((f) => !isStyle(f)) ? p.text.length : 0), 0) <= MAX_MOVING);
  let seen = $state(false);
  let asked = $state(false);
  let round = $state(0);
  const still = calm();
  const playing = $derived(animate && seen && (!still || asked));

  /** words stay whole, so that moving letters never break a line in the middle */
  const words = (s: string) => s.split(/(\s+)/).filter(Boolean);
</script>

{#if !ranges.length}{text}{:else}
  <span class="sr">{text}</span>
  <span class="fx" use:inview={() => (seen = true)} aria-hidden="true">{#key round}{#each parts as p, n (n)}{@const move = p.fx.find((f) => !isStyle(f))}<span class={p.fx.filter(isStyle).join(" ")} class:big={move === "big"} class:small={move === "small"}>{#if move && animate}{#each words(p.text) as word, w (w)}{#if /^\s+$/.test(word)}{word}{:else}{@const before = words(p.text).slice(0, w).join("").length}<span class="word" class:beat={move === "beat"} class:play={playing && move === "beat"}>{#each graphemes(word) as ch, i (i)}<span class="ch {move}" data-c={ch} class:play={playing} style:--n={before + i} style:--i={w * 3 + i} style:--x={((i * 37 + w * 11) % 13) - 6} style:--y={((i * 53 + w * 7) % 11) - 5}>{ch}</span>{/each}</span>{/if}{/each}{:else}{p.text}{/if}</span>{/each}{/key}</span>
  {#if replay && still && movers && animate}
    <button type="button" class="again" onclick={() => { asked = true; round++; }}>{mt("fx.replay")}</button>
  {/if}
{/if}

<style>
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .b { font-weight: 720; }
  .i { font-style: italic; }
  .u { text-decoration: underline; }
  .s { text-decoration: line-through; }
  .u.s { text-decoration: underline line-through; }
  .big { font-size: 1.55em; line-height: 1.25; }
  .small { font-size: 0.72em; }
  .word { display: inline-block; white-space: nowrap; }
  .ch { display: inline-block; white-space: pre; }
  .ch.play { animation-duration: 1.2s; animation-iteration-count: 3; animation-timing-function: ease-in-out; }
  .big.play { animation: big 1.4s ease-in-out 2; }
  .small.play { animation: small 1.4s ease-in-out 2; }
  .shake.play { animation-name: shake; animation-duration: 0.7s; }
  .nod.play { animation-name: nod; }
  .explode.play { animation-name: explode; animation-duration: 1.6s; animation-iteration-count: 2; }
  .ripple.play { animation-name: ripple; animation-delay: calc(var(--i) * 45ms); }
  .bloom.play { animation-name: bloom; animation-delay: calc(var(--i) * 60ms); animation-iteration-count: 2; animation-fill-mode: backwards; }
  .jitter.play { animation-name: jitter; animation-duration: 0.45s; animation-iteration-count: 6; animation-timing-function: linear; animation-delay: calc(var(--i) * -37ms); }
  .glow { position: relative; }
  /* a lit copy of the letter fades in over it: only its opacity moves */
  .glow::after { content: attr(data-c); position: absolute; left: 0; top: 0; color: #fff; text-shadow: 0 0 4px #fff, 0 0 10px var(--accent), 0 0 18px var(--accent); opacity: 0; pointer-events: none; }
  .glow.play { animation-name: glow; animation-duration: 1.8s; animation-delay: calc(var(--i) * 70ms); }
  .glow.play::after { animation: lit 1.8s ease-in-out calc(var(--i) * 70ms) 3; }
  @keyframes glow { 25% { transform: translateY(-2px) scale(1.08); } 50% { transform: none; } }
  @keyframes lit { 25% { opacity: 1; } 55% { opacity: 0; } }
  /* own bubble: white letters on the accent colour are hard to read, so the lit copy is dark with a light rim */
  :global(.bubble.mine) .glow::after { color: var(--accent-ink); text-shadow: 0 0 2px #fff, 0 0 3px #fff, 0 0 8px #fff, 0 0 14px #fff; }
  /* one letter after the other, each with the caret under it for a moment */
  .type, .prism, .glitch { position: relative; }
  .type.play { animation: type 0.01s linear calc(var(--n) * 65ms) 1 backwards; }
  .type.play::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: currentColor; opacity: 0; animation: caret 0.16s linear calc(var(--n) * 65ms) 1; }
  @keyframes type { from, to { opacity: 0; } }
  @keyframes caret { from, to { opacity: 1; } }
  /* light through a crystal: a coloured copy of each letter passes by */
  .prism::after { content: attr(data-c); position: absolute; left: 0; top: 0; color: hsl(calc(var(--n) * 32) 95% 74%); opacity: 0; pointer-events: none; }
  :global(.bubble.mine) .prism::after { color: hsl(calc(var(--n) * 32) 90% 26%); }
  .prism.play { animation-name: none; }
  .prism.play::after { animation: lit 2.2s ease-in-out calc(var(--n) * 80ms) 3; }
  .fall.play { animation: fall 0.9s cubic-bezier(0.3, 0.6, 0.4, 1) calc(var(--n) * 55ms) 1 backwards; }
  @keyframes fall { 0% { transform: translateY(-15px) rotate(calc(var(--x) * 9deg)); opacity: 0; } 55% { transform: translateY(2px); opacity: 1; } 75% { transform: translateY(-4px); } }
  .beat.play { animation: beat 1.3s ease-in-out 3; transform-origin: 50% 70%; }
  .ch.beat.play { animation: none; }
  @keyframes beat { 12% { transform: scale(1.11); } 24% { transform: scale(1.01); } 36% { transform: scale(1.07); } 55% { transform: none; } }
  /* two coloured copies slip sideways in short bursts, fewer than three a second */
  .glitch::before, .glitch::after { content: attr(data-c); position: absolute; left: 0; top: 0; opacity: 0; pointer-events: none; }
  .glitch::before { color: #5cf0ff; }
  .glitch::after { color: #ff5c9d; }
  :global(.bubble.mine) .glitch::before { color: #00687a; }
  :global(.bubble.mine) .glitch::after { color: #a3004c; }
  .glitch.play { animation: glitch 1.1s steps(1) 3; }
  .glitch.play::before { animation: slip 1.1s steps(1) 3; }
  .glitch.play::after { animation: slip 1.1s steps(1) 3 reverse; }
  @keyframes glitch { 20% { transform: translateX(2px) skewX(-5deg); } 28% { transform: translateX(-1px); } 36% { transform: none; } }
  @keyframes slip { 0%, 100% { opacity: 0; } 18% { opacity: 0.9; transform: translate(-2px, -1px); } 30% { opacity: 0.8; transform: translate(2px, 1px); } 40% { opacity: 0; } 68% { opacity: 0.7; transform: translate(2px, 0); } 76% { opacity: 0; } }
  @keyframes big { 40% { transform: scale(1.3); } }
  @keyframes small { 40% { transform: scale(0.65); } }
  @keyframes shake { 20%, 60% { transform: translateX(-3px) rotate(-3deg); } 40%, 80% { transform: translateX(3px) rotate(3deg); } }
  @keyframes nod { 30% { transform: translateY(4px); } 60% { transform: translateY(-3px); } }
  @keyframes explode { 35%, 50% { transform: translate(calc(var(--x) * 4px), calc(var(--y) * 4px)) rotate(calc(var(--x) * 8deg)) scale(1.3); opacity: 0.55; } }
  @keyframes ripple { 25% { transform: translateY(-6px) scale(1.12); } 50% { transform: none; } }
  @keyframes bloom { 0% { transform: scale(0.2) rotate(-40deg); opacity: 0; } 70% { transform: scale(1.25); opacity: 1; } }
  @keyframes jitter { 20% { transform: translate(1px, -1.5px); } 40% { transform: translate(-1.5px, 0.5px); } 60% { transform: translate(1px, 1px); } 80% { transform: translate(-0.5px, -1px); } }
  .again { display: block; margin-top: 2px; min-height: 32px; font-size: 0.75rem; text-decoration: underline; opacity: 0.85; }
</style>
