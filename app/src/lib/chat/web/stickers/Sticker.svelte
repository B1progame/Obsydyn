<!-- Our stickers. The first twelve are drawn here: they move a few times and then rest; a tap on a sent one plays it
     again (the caller re-creates it). The others are scenes of their own, loaded when first shown (Scene.svelte). -->
<script lang="ts" module>
  // one request for all of them; a failed one is tried again with the next sticker
  let loading: Promise<typeof import("./Scene.svelte")> | undefined;
  const scenes = () => (loading ??= import("./Scene.svelte").catch((e) => { loading = undefined; throw e; }));
</script>

<script lang="ts">
  import { i18n, tx } from "../i18n.svelte";
  import { STICKERS, type StickerId } from "./ids";

  let { id, size = 132 }: { id: StickerId; size?: number } = $props();
  const word = $derived(tx(...STICKERS[id]));
  // accent colour, movement of the middle piece, and which picture it is
  const LOOK: Record<StickerId, [hue: string, move?: string, art?: "gem" | "pad" | "beam" | "moon" | "cup"]> = {
    yes: ["#6fdcab", "nod", "gem"], no: ["#ff8a80", "shake", "gem"], soon: ["#8aa4ff", "run", "beam"], gg: ["#a999ff", "pop", "pad"],
    lol: ["#ffc062", "jig", "gem"], go: ["#5cd2e8", "run", "pad"], wait: ["#c9a6ff", "breathe", "beam"], thanks: ["#ff8cc8", "breathe", "gem"],
    gn: ["#8aa4ff", "breathe", "moon"], hi: ["#5fdca6", "wave", "gem"], wow: ["#ffc062", "pop", "beam"], win: ["#ffd479", "pop", "cup"],
    morning: ["#ffc062"], birthday: ["#ff8cc8"], love: ["#ff6f9d"], sorry: ["#8aa4ff"], pizza: ["#ffb04d"], coffee: ["#e0a672"], rage: ["#ff7a6b"], afk: ["#c9a6ff"],
    sad: ["#7da2ff"], angry: ["#ff6b5e"], tired: ["#9d8cff"], playing: ["#5cd2e8"], onemore: ["#a999ff"], lag: ["#ffc062"], back: ["#5fdca6"], online: ["#6fdcab"],
    party: ["#ff8cc8"], luck: ["#6fdc8a"], wp: ["#5cd2e8"], congrats: ["#ffd479"], facepalm: ["#c9a6ff"], thinking: ["#8aa4ff"], fire: ["#ff9a4d"], call: ["#6fdcab"],
  };
  const look = $derived(LOOK[id]);
  const FACE: Partial<Record<StickerId, string>> = {
    yes: "M47 50l9 9 17-18", no: "M49 42l22 20M71 42 49 62", lol: "M45 48l8 4-8 4M75 48l-8 4 8 4M50 62q10 12 20 0Z",
    thanks: "M60 64s-14-8-14-17a7.5 7.5 0 0 1 14-3 7.5 7.5 0 0 1 14 3c0 9-14 17-14 17Z", hi: "M50 46v4M70 46v4M49 58q11 10 22 0",
  };
</script>

<span class="sticker" class:old={!!look[2]} style:--c={look[0]} style:width="{size}px" role="img" aria-label={word}>
  <!-- what moves is a whole layer of its own: a group moving inside one drawing repaints the whole chat at every step -->
  <span class="pic" aria-hidden="true">
  {#if !look[2]}
    {#await scenes() then s}<s.default id={id as never} />{/await}
  {:else}
  <svg viewBox="0 0 120 120">
    <circle class="halo" cx="60" cy="52" r="44" />
  </svg>
  <svg viewBox="0 0 120 120" class="art {look[1]}">
      {#if look[2] === "gem"}
        <path class="stone" d="M38 20h44l20 24-42 46-42-46Z" />
        <path class="facet" d="M38 20l10 24h24l10-24M18 44h84M48 44l12 46 12-46" />
        <path class="face" d={FACE[id] ?? ""} />
      {:else if look[2] === "pad"}
        <path class="stone" d="M36 32h48c14 0 22 18 24 34 2 14-12 20-20 8l-8-10H40l-8 10c-8 12-22 6-20-8 2-16 10-34 24-34Z" />
        <path class="face" d="M34 46v14M27 53h14" />
        <circle class="dot" cx="80" cy="47" r="4" /><circle class="dot" cx="90" cy="57" r="4" />
      {:else if look[2] === "beam"}
        <path class="stone" d="M60 10l18 30-18 52-18-52Z" />
        <path class="facet" d="M42 40h36M60 10v82" />
        <path class="face" d={id === "soon" ? "M10 40h20M6 54h26M14 68h16M90 40h20M88 54h26M90 68h16" : id === "wait" ? "M20 52h.1M32 52h.1M88 52h.1M100 52h.1" : "M22 22l12 12M98 22 86 34M16 58h16M104 58H88M26 88l10-10M94 88 84 78"} />
      {:else if look[2] === "moon"}
        <path class="stone" d="M70 14a38 38 0 1 0 28 62 32 32 0 0 1-28-62Z" />
        <path class="face" d="M82 26h12l-12 14h12M100 46h8l-8 10h8" />
      {:else}
        <path class="stone" d="M36 18h48v18c0 18-11 30-24 30S36 54 36 36Z" />
        <path class="face" d="M36 26H22c0 14 7 22 18 22M84 26h14c0 14-7 22-18 22M60 66v16M44 90h32M48 82h24" />
        <path class="facet" d="M60 28l4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1Z" />
      {/if}
  </svg>
  <svg viewBox="0 0 120 120" class="glint"><path d="M98 16l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" /><path d="M16 82l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" /></svg>
  {/if}
  </span>
  <b>{word}</b>
</span>

<style>
  .sticker { display: inline-flex; flex-direction: column; align-items: center; max-width: 100%; }
  /* a shadow filter over endlessly moving layers would be worked out anew each frame: only the resting ones have it */
  .sticker.old { filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.45)); }
  .sticker:not(.old) b { position: relative; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45); }
  .pic { position: relative; display: block; width: 100%; aspect-ratio: 1; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  b { margin-top: -6px; padding: 2px 12px; border-radius: 999px; background: #14151c; border: 1px solid color-mix(in srgb, var(--c) 60%, transparent); color: #fff; font-size: 0.85rem; white-space: nowrap; }
  .halo { fill: var(--c); opacity: 0.13; }
  .stone { fill: #171922; stroke: var(--c); stroke-width: 2.5; stroke-linejoin: round; }
  .facet { fill: none; stroke: var(--c); stroke-width: 1.2; opacity: 0.45; stroke-linejoin: round; }
  .face { fill: none; stroke: #fff; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
  .dot { fill: var(--c); }
  .glint { fill: var(--c); transform-origin: 50% 43.33%; animation: glint 1.6s ease-in-out 4; }
  .art { transform-origin: 50% 46.67%; animation-duration: 1.4s; animation-iteration-count: 4; animation-timing-function: ease-in-out; }
  .nod { animation-name: nod; } .shake { animation-name: shake; } .run { animation-name: run; } .pop { animation-name: pop; }
  .jig { animation-name: jig; } .breathe { animation-name: breathe; } .wave { animation-name: wave; }
  @keyframes glint { 50% { opacity: 0.25; transform: scale(0.94); } }
  @keyframes nod { 30% { transform: translateY(5.83%) scale(1.02, 0.96); } 60% { transform: translateY(-2.5%); } }
  @keyframes shake { 20%, 60% { transform: translateX(-5.83%) rotate(-4deg); } 40%, 80% { transform: translateX(5.83%) rotate(4deg); } }
  @keyframes run { 30% { transform: translateX(-5%); } 65% { transform: translateX(7.5%) skewX(-6deg); } }
  @keyframes pop { 25% { transform: scale(1.14); } 45% { transform: scale(0.96); } 65% { transform: scale(1.04); } }
  @keyframes jig { 25% { transform: rotate(-9deg) translateY(-3.33%); } 50% { transform: rotate(8deg); } 75% { transform: rotate(-5deg) translateY(-1.67%); } }
  @keyframes breathe { 50% { transform: scale(1.07); } }
  @keyframes wave { 25% { transform: rotate(12deg); } 50% { transform: rotate(-8deg); } 75% { transform: rotate(6deg); } }
  @media (prefers-reduced-motion: reduce) { .art, .glint { animation: none; } }
</style>
