<script lang="ts">
  // The day as a ring of 24 hours: every hour of the clock is a bar that grows outwards by how much you played in it.
  // The hours of the part of the day you play in most are lit.
  import { PARTS } from './wrapcalc'
  import { hourLabel, fmt } from './wrapfmt'
  let { hours, best, share, label, acc, still = false }: { hours: number[]; best: number; share: number; label: string; acc: string; still?: boolean } = $props()
  const C = 390, R0 = 190, MAXL = 140
  const max = $derived(Math.max(1, ...hours))
  const from = $derived(best >= 0 ? PARTS[best].from : -1), to = $derived(best >= 0 ? PARTS[best].to : -1)
  const lit = (h: number) => (from < 0 ? false : (h < 5 ? h + 24 : h) >= from && (h < 5 ? h + 24 : h) < to)
  const bars = $derived(hours.map((v, h) => ({ h, len: v >= 60 ? 14 + (v / max) * (MAXL - 14) : 6, a: (h / 24) * 360 + 7.5, lit: lit(h), play: v >= 60 })))
</script>

<svg class="ring" viewBox="0 0 {C * 2} {C * 2}" role="img" aria-label={label} class:still>
  <circle cx={C} cy={C} r={R0 - 14} fill="rgba(5,6,11,0.5)" stroke="rgba(255,255,255,0.3)" stroke-width="1.5" />
  {#each bars as b (b.h)}
    <g transform="rotate({b.a} {C} {C})">
      <rect class="b" class:lit={b.lit} class:play={b.play} style:--i={b.h} x={C - 11} y={C - R0 - b.len} width="22" height={b.len} rx="11" />
    </g>
  {/each}
  {#each [0, 6, 12, 18] as h}
    {@const a = ((h / 24) * 360 - 90 + 0) * (Math.PI / 180)}
    <text class="tk" x={C + Math.cos(a) * (R0 + MAXL + 38)} y={C + Math.sin(a) * (R0 + MAXL + 38) + 11} text-anchor="middle">{hourLabel(h)}</text>
  {/each}
  <text class="mid" x={C} y={C + 14} text-anchor="middle">{fmt(Math.round(share * 100))} %</text>
  <text class="midl" x={C} y={C + 62} text-anchor="middle">{label}</text>
</svg>

<style>
  .ring { width: 100%; height: auto; display: block; overflow: visible; }
  .b { fill: rgba(255, 255, 255, 0.2); transform-box: fill-box; transform-origin: 50% 100%; animation: wr-ring 1s calc(var(--i) * 40ms + 800ms) cubic-bezier(0.22, 1, 0.36, 1) both; }
  .b.play { fill: rgba(255, 255, 255, 0.62); }
  .b.lit.play { fill: var(--wa); }
  .still .b { animation: none; }
  @keyframes wr-ring { from { transform: scaleY(0.05); opacity: 0; } to { transform: none; opacity: 1; } }
  .tk { fill: rgba(244, 246, 251, 0.92); font-size: 32px; font-weight: 650; }
  .mid { fill: #fff; font-size: 104px; font-weight: 800; letter-spacing: -0.04em; }
  .midl { fill: rgba(244, 246, 251, 0.92); font-size: 28px; font-weight: 560; }
</style>
