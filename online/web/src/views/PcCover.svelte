<script lang="ts">
  // A game of the own library: its cover where the PC has sent one, else a drawn one. The same name always
  // gets the same colours and the same motif.
  import GamePic from "../lib/pics/GamePic.svelte";

  let { title, id = "", wide = false }: { title: string; id?: string; wide?: boolean } = $props();
  const seed = $derived([...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7));
  const hue = $derived(seed % 360);
  const motif = $derived((seed >>> 9) % 4);
  const letters = $derived(title.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase() || "?");
  const w = $derived(wide ? 192 : 90);
</script>

<span class="box" class:wide>
<GamePic name={title} {id}>
<svg viewBox="0 0 {w} 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width={w} height="120" fill="hsl({hue} 46% 17%)" />
  <circle cx={w * 0.2} cy="12" r="70" fill="hsl({hue} 70% 55%)" opacity="0.34" />
  <circle cx={w * 0.95} cy="112" r="60" fill="hsl({(hue + 55) % 360} 70% 52%)" opacity="0.3" />
  <g fill="none" stroke="hsl({hue} 90% 86%)" stroke-opacity="0.32" stroke-width="1.2">
    {#if motif === 0}
      {#each [16, 28, 42, 58] as r}<circle cx={w / 2} cy="56" {r} />{/each}
    {:else if motif === 1}
      {#each [0, 1, 2, 3, 4, 5] as i}<path d="M{-20 + i * (w / 4)} 130L{40 + i * (w / 4)} -10" />{/each}
    {:else if motif === 2}
      <path d="M0 92L{w * 0.3} 60L{w * 0.52} 82L{w * 0.74} 48L{w} 80M0 108L{w * 0.4} 82L{w * 0.7} 104L{w} 90" /><circle cx={w * 0.72} cy="24" r="10" />
    {:else}
      <ellipse cx={w / 2} cy="56" rx={w * 0.44} ry="14" transform="rotate(-18 {w / 2} 56)" /><ellipse cx={w / 2} cy="56" rx={w * 0.44} ry="14" transform="rotate(38 {w / 2} 56)" />
    {/if}
  </g>
  <text x={w / 2} y="68" text-anchor="middle" font-size="32" font-weight="700" letter-spacing="1" fill="#fff" fill-opacity="0.95">{letters}</text>
</svg>
</GamePic>
</span>

<style>
  svg { display: block; width: 100%; height: 100%; }
  .box { display: block; width: 100%; height: 100%; }
  /* a tall cover in the wide place stands whole, over the drawn background */
  .wide :global(.gp img) { object-fit: contain; padding-block: 8px; box-sizing: border-box; filter: drop-shadow(0 8px 14px rgba(0, 0, 0, 0.45)); }
</style>
