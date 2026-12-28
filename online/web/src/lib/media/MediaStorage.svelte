<!-- The settings card: how much room the media takes here, whether photos load by themselves, how long they stay. -->
<script lang="ts">
  import { mt, fileSize } from "./medialang";
  import { prefs, setPrefs } from "./prefs";

  let { used, onclear, onkeep }: { used: () => Promise<number>; onclear: () => Promise<void>; onkeep?: (days: number) => void } = $props();
  let bytes = $state(0);
  let auto = $state(prefs.auto());
  let days = $state(prefs.days());
  const look = () => used().then((n) => (bytes = n)).catch(() => {});
  look();
</script>

<section class="panel" aria-labelledby="media-h">
  <h2 id="media-h">{mt("store.title")}</h2>
  <p class="quiet">{mt("store.used", { size: fileSize(bytes) })}</p>
  <label class="line"><span>{mt("store.auto")}</span><input type="checkbox" bind:checked={auto} onchange={() => setPrefs({ auto })} /></label>
  <label class="line"><span>{mt("store.keep")}</span>
    <select bind:value={days} onchange={() => { setPrefs({ days }); onkeep?.(days); }}>
      {#each [7, 30, 90] as n (n)}<option value={n}>{mt("store.days", { n })}</option>{/each}
      <option value={0}>{mt("store.always")}</option>
    </select>
  </label>
  <button class="btn danger" onclick={() => onclear().then(look)}>{mt("store.clear")}</button>
  <p class="hint">{mt("store.hint")}</p>
</section>

<style>
  section { display: flex; flex-direction: column; gap: 10px; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; }
  .line span { min-width: 0; }
  input { width: 22px; height: 22px; flex: none; accent-color: var(--accent); }
  select { flex: none; min-height: 44px; padding: 0 12px; border-radius: var(--r-s); background: var(--panel-2); border: 1px solid var(--line-2); color: var(--ink); font-size: 16px; }
</style>
