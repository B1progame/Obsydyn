<!-- "Send a game": the games on my own PC, most recently played first. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { extras } from "../extras.svelte";
  import { t } from "../i18n.svelte";
  import Sheet from "../Sheet.svelte";
  import GameTile from "./GameTile.svelte";
  import { messagePicture } from "../pics/pics.svelte";
  import { ensurePcs, myGames } from "./mygames.svelte";
  import type { PlayGame } from "../media/payload";

  let { onpick, onclose }: { onpick: (game: PlayGame) => void; onclose: () => void } = $props();
  let query = $state("");
  const all = $derived(myGames());
  const shown = $derived(all.filter((g) => g.n.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 200));
  const off = $derived(extras.pcsLoaded && all.length > 0 && !extras.pcs.some((p) => p.online));
  onMount(ensurePcs);

  /** a friend who does not have the game sees the cover too */
  let sending = false;
  async function pick(g: PlayGame) {
    if (sending) return;
    sending = true;
    const p = await messagePicture(g.n);
    onpick({ n: g.n, k: g.k, i: g.i, ...(p ? { p } : {}) });
  }
</script>

<Sheet title={t("play.send")} {onclose}>
  {#if !all.length}
    <p class="note">{extras.pcsLoaded ? t("play.empty") : "…"}</p>
  {:else}
    {#if off}<p class="note">{t("play.off")}</p>{/if}
    <input class="search" type="search" bind:value={query} placeholder={t("play.search")} aria-label={t("play.search")} autocomplete="off" />
    <ul class="mygames">
      {#each shown as g (g.k + g.i + g.n)}
        <li><button type="button" onclick={() => pick(g)}><GameTile name={g.n} /><span>{g.n}</span></button></li>
      {:else}
        <li class="note">{t("play.none")}</li>
      {/each}
    </ul>
  {/if}
</Sheet>

<style>
  .note { margin: 0 0 12px; color: var(--muted); list-style: none; }
  .search { width: 100%; box-sizing: border-box; min-height: 44px; margin-bottom: 10px; padding: 0 14px; border-radius: 14px; border: 1px solid var(--line-2); background: var(--well); color: var(--ink); font: inherit; font-size: 16px; }
  .mygames { list-style: none; margin: 0; padding: 0; max-height: min(52vh, 440px); overflow-y: auto; }
  .mygames button { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 64px; padding: 6px; border: 0; border-radius: 14px; background: none; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
  .mygames button:hover, .mygames button:focus-visible { background: var(--well-2); outline-offset: -2px; }
  .mygames span:last-child { min-width: 0; overflow-wrap: anywhere; font-weight: 600; }
</style>
