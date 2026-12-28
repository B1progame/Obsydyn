<script lang="ts">
  import { onMount } from "svelte";
  import { myShowcase, publishShowcase, removeShowcase } from "./plans.svelte";
  import { FAVOURITES, trophyKey, type Trophy } from "./plans";
  import { t, errText } from "./i18n.svelte";
  import { toast } from "./ui.svelte";
  import MiniPic from "./pics/MiniPic.svelte";
  import Icon from "./Icon.svelte";
  import Sheet from "./Sheet.svelte";

  let on = $state(false), busy = $state(false), choosing = $state(false), ready = $state(false);
  let picked = $state<Trophy[]>([]), list = $state<Trophy[]>([]), draft = $state<Trophy[]>([]);
  let query = $state("");
  const has = (l: Trophy[], x: Trophy) => l.some((y) => trophyKey(y) === trophyKey(x));
  const found = $derived(list.filter((x) => (x.name + " " + x.game).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60));

  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try { await work(); } catch (e: any) { toast(errText(e?.code ?? "")); }
    busy = false;
  }
  onMount(() => {
    myShowcase().then(async (r) => {
      ({ on, picked, list } = r);
      ready = true;
      // new friends and devices since last time get their copy
      if (on && picked.length) await publishShowcase(picked);
    }).catch(() => {});
  });
  const toggle = (x: Trophy) => (draft = has(draft, x) ? draft.filter((y) => trophyKey(y) !== trophyKey(x)) : draft.length < FAVOURITES ? [...draft, x] : draft);
  const save = () => run(async () => {
    if (draft.length) await publishShowcase(draft); else await removeShowcase();
    picked = draft; on = !!draft.length; choosing = false;
  });
  const remove = () => run(async () => { await removeShowcase(); picked = []; on = false; });
</script>

{#if ready}
  <section class="panel" aria-label={t("fav.title")}>
    <h2>{t("fav.title")}</h2>
    <p class="hint">{t("fav.hint")}</p>
    {#if picked.length}
      <ul class="picked">{#each picked as x (trophyKey(x))}<li><MiniPic name={x.game}><Icon name="trophy" /></MiniPic><span class="meta"><b>{x.name}</b><span>{x.game}</span></span></li>{/each}</ul>
    {/if}
    {#if !list.length && !picked.length}<p class="quiet">{t("fav.noList")}</p>{/if}
    <div class="pair">
      {#if list.length}<button type="button" class="btn small" disabled={busy} onclick={() => { draft = [...picked]; query = ""; choosing = true; }}>{t("fav.choose", { n: picked.length })}</button>{/if}
      {#if on}<button type="button" class="btn small danger" disabled={busy} onclick={remove}>{t("fav.remove")}</button>{/if}
    </div>
  </section>
{/if}

{#if choosing}
  <Sheet title={t("fav.title")} onclose={() => (choosing = false)}>
    <input class="input" type="search" bind:value={query} placeholder={t("fav.search")} aria-label={t("fav.search")} />
    <ul class="options">
      {#each found as x (trophyKey(x))}
        <li><button type="button" class="row-item" aria-pressed={has(draft, x)} disabled={!has(draft, x) && draft.length >= FAVOURITES} onclick={() => toggle(x)}>
          <Icon name={has(draft, x) ? "check" : "trophy"} /><span class="meta"><b>{x.name}</b><span>{x.game}</span></span>
        </button></li>
      {/each}
    </ul>
    <button type="button" class="btn primary" disabled={busy} onclick={save}>{draft.length ? t("fav.show") : t("fav.remove")}</button>
  </Sheet>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .picked { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
  .picked li { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .options { max-height: 46vh; overflow-y: auto; margin: 12px 0; }
  .options button { width: 100%; text-align: left; }
  .options button[aria-pressed="true"] { background: var(--panel-3); }
</style>
