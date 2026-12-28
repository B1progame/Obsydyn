<script lang="ts">
  import { friendTrophies, type Trophies } from "./extras.svelte";
  import { t, when } from "./i18n.svelte";
  import Icon from "./Icon.svelte";
  import MiniPic from "./pics/MiniPic.svelte";

  let { friend }: { friend: string } = $props();
  let data = $state<Trophies | null>(null);
  $effect(() => { const id = friend; data = null; friendTrophies(id).then((r) => { if (id === friend) data = r; }).catch(() => {}); });
</script>

<!-- only there when this friend chose to share -->
{#if data}
  <section class="friend-trophies" aria-label={t("trophy.title")}>
    <p class="label">{t("trophy.title")}</p>
    <p class="quiet">{t("trophy.counts", { earned: data.earned, total: data.total, games: data.games })}</p>
    {#if data.showcase.length}
      <ul class="showcase">{#each data.showcase as x}<li><MiniPic name={x.game}><Icon name="trophy" /></MiniPic><b>{x.name}</b><span>{x.game}</span></li>{/each}</ul>
    {/if}
    {#if data.latest.length}
      <p class="label">{t("trophy.latest")}</p>
      <ul class="latest">{#each data.latest as x}<li><b>{x.name}</b><span>{x.game}{x.at ? " · " + when(x.at) : ""}</span></li>{/each}</ul>
    {/if}
  </section>
{/if}
