<script lang="ts">
  // What the buttons do, shown only while a controller is in use. Drawn, in the symbols of the pad in hand.
  import { t } from "../lib/i18n.svelte";
  import type { Kind } from "./pad";
  let { kind, inCall }: { kind: Kind; inCall: boolean } = $props();
  const ps = ["M8 8l8 8M16 8l-8 8", "M12 6.500a5.500 5.500 0 1 0 0 11a5.500 5.500 0 1 0 0-11Z", "M7.500 7.500h9v9h-9Z", "M12 6.500l5.500 10h-11Z"];
  const xbox = ["M8 17l4-10 4 10M9.500 13.500h5", "M9 7v10h4a2.500 2.500 0 0 0 0-5H9h3.500a2.500 2.500 0 0 0 0-5H9", "M8 7l8 10M16 7L8 17", "M8 7l4 5 4-5M12 12v5"];
  // any other controller: four dots, the one meant filled (bottom, right, left, top, like A B X Y)
  const AT = [[12, 17], [17, 12], [7, 12], [12, 7]];
  const any = (n: number) => AT.map(([x, y], i) => `M${x} ${y}m-${i === n ? 2.4 : 1.1} 0a${i === n ? "2.4 2.4" : "1.1 1.1"} 0 1 0 ${i === n ? 4.8 : 2.2} 0a${i === n ? "2.4 2.4" : "1.1 1.1"} 0 1 0 -${i === n ? 4.8 : 2.2} 0`).join("");
  const list = $derived([[0, "desk.hint.open"], [1, "desk.hint.back"], [2, inCall ? "desk.hint.mute" : "desk.hint.more"], [3, "desk.hint.write"]] as const);
</script>

<div class="hints" aria-hidden="true">
  {#each list as [i, key] (i)}
    <span><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" /><path d={kind === "ps" ? ps[i] : kind === "xbox" ? xbox[i] : any(i)} /></svg>{t(key)}</span>
  {/each}
  <span><b>{kind === "xbox" ? "LB RB" : "L1 R1"}</b>{t("desk.hint.switch")}</span>
</div>

<style>
  .hints { position: fixed; right: 14px; bottom: 12px; z-index: 40; display: flex; gap: 14px; padding: 8px 14px; border-radius: 999px; background: rgb(14 16 26 / 92%); border: 1px solid rgb(255 255 255 / 12%); font-size: 0.8rem; pointer-events: none; }
  span { display: inline-flex; align-items: center; gap: 6px; }
  svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  circle { stroke: rgb(255 255 255 / 28%); stroke-width: 1.2; }
  b { font-size: 0.72rem; padding: 1px 6px; border: 1px solid rgb(255 255 255 / 28%); border-radius: 6px; }
  @media (max-width: 760px) { .hints { display: none; } }
</style>
