<script lang="ts">
  // The counter, tucked away at the end of the profile: a small stone, and behind it the hints.
  import { t } from "../i18n.svelte";
  import { eggs, EGGS } from "./found.svelte";
  let open = $state(false);
</script>

<div class="secrets">
  <button class="stone" aria-expanded={open} aria-label={t("egg.title")} onclick={() => (open = !open)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h10l4 5-9 10-9-10z M3 10h18 M9 10l3 10 3-10 M7 5l2 5 3-5 3 5 2-5" /></svg>
    {#if eggs.found.length}<span>{t("egg.count", { n: eggs.found.length, all: EGGS.length })}</span>{/if}
  </button>
  {#if open}
    <ul class="panel">
      {#each EGGS as e}
        {@const got = eggs.found.includes(e)}
        <li class:got><i aria-hidden="true"></i><span>{t("egg.hint." + e)}</span>{#if got}<span class="sr">{t("egg.done")}</span>{/if}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .secrets { display: flex; flex-direction: column; gap: 10px; align-items: center; }
  .stone { display: inline-flex; align-items: center; gap: 8px; min-width: 44px; min-height: 44px; justify-content: center; background: none; border: 0; color: var(--muted); font: inherit; font-size: 0.82rem; cursor: pointer; border-radius: var(--r-full); }
  .stone svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linejoin: round; opacity: 0.65; }
  ul { list-style: none; margin: 0; width: 100%; display: flex; flex-direction: column; gap: 10px; }
  li { display: flex; gap: 10px; align-items: baseline; color: var(--muted); font-size: 0.9rem; }
  li i { flex: none; width: 8px; height: 8px; transform: rotate(45deg); border: 1px solid currentColor; }
  li.got { color: var(--ink); }
  li.got i { background: var(--accent); border-color: var(--accent); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
