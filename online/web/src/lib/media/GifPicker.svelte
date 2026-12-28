<!-- Stickers of our own and GIF files from this device. There is no GIF search: the services' terms do not allow
     passing searches through our server, and asking them straight from the phone would hand them who searches what. -->
<script lang="ts">
  import Sheet from "../Sheet.svelte";
  import Sticker from "../stickers/Sticker.svelte";
  import type { StickerId } from "../stickers/ids";
  import { CATS, findStickers, recent, used } from "../stickers/cats";
  import MIcon from "./MIcon.svelte";
  import { mt } from "./medialang";

  let { onsticker, onfiles, onclose }: { onsticker: (id: StickerId) => void; onfiles: (files: File[]) => void; onclose: () => void } = $props();
  let input = $state<HTMLInputElement>();
  const last = recent();
  const tabs = [...(last.length ? ["recent" as const] : []), "greet", "feel", "game", "day"] as const;
  let tab = $state<(typeof tabs)[number]>(tabs[0]!);
  let query = $state("");
  const shown = $derived(query.trim() ? findStickers(query) : tab === "recent" ? last : CATS[tab]);
  function pick(id: StickerId) { used(id); onsticker(id); }
  function picked() {
    const files = [...(input!.files ?? [])];
    input!.value = "";
    if (files.length) onfiles(files);
  }
</script>

<Sheet title={mt("gif.title")} {onclose}>
  <input class="find" type="search" bind:value={query} placeholder={mt("gif.search")} aria-label={mt("gif.search")} autocomplete="off" enterkeyhint="search" />
  <div class="cats" role="group" aria-label={mt("gif.stickers")}>
    {#each tabs as c (c)}<button type="button" aria-pressed={!query.trim() && tab === c} onclick={() => { tab = c; query = ""; }}>{mt("gif.cat." + c)}</button>{/each}
  </div>
  <div class="grid">
    {#each shown as id (id)}
      <button onclick={() => pick(id)}><Sticker {id} size={84} /></button>
    {:else}
      <p class="hint">{mt("gif.nothing")}</p>
    {/each}
  </div>
  <button class="btn" onclick={() => input!.click()}><MIcon name="gif" />{mt("gif.own")}</button>
  <p class="hint">{mt("gif.ownHint")}</p>
  <input bind:this={input} type="file" accept="image/gif" multiple hidden onchange={picked} />
</Sheet>

<style>
  .find { width: 100%; min-height: 44px; padding: 0 16px; border-radius: 22px; background: var(--well); border: 1px solid var(--line-2); font-size: 16px; }
  .cats { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; flex: none; }
  .cats button { flex: 1 0 auto; min-height: 40px; padding: 0 12px; border-radius: var(--r-full); border: 1px solid var(--line); color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
  .cats button[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); color: var(--ink); }
  .grid p { grid-column: 1 / -1; text-align: center; }
  .grid { height: min(42vh, 340px); align-content: start; display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; overflow: auto; overscroll-behavior: contain; }
  .grid button { display: grid; place-items: center; padding: 8px 2px; border-radius: 16px; min-width: 0; }
  /* long names wrap in the narrow cells instead of running into the neighbour */
  .grid :global(.sticker b) { max-width: 100%; padding: 2px 8px; border-radius: 12px; font-size: 0.74rem; white-space: normal; text-align: center; }
  .grid button:hover, .grid button:focus-visible { background: var(--well-2); outline-offset: -2px; }
</style>
