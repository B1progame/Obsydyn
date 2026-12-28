<script lang="ts">
  import { friendShowcase } from "./plans.svelte";
  import { trophyKey, type Trophy } from "./plans";
  import { t } from "./i18n.svelte";
  import Icon from "./Icon.svelte";
  import MiniPic from "./pics/MiniPic.svelte";

  let { friend }: { friend: string } = $props();
  let items = $state<Trophy[]>([]);
  $effect(() => { const id = friend; items = []; friendShowcase(id).then((r) => { if (id === friend) items = r; }).catch(() => {}); });
</script>

<!-- only there when this friend chose to show some -->
{#if items.length}
  <section class="friend-trophies" aria-label={t("fav.title")}>
    <p class="label">{t("fav.title")}</p>
    <ul class="showcase">{#each items as x (trophyKey(x))}<li><MiniPic name={x.game}><Icon name="trophy" /></MiniPic><b>{x.name}</b><span>{x.game}</span></li>{/each}</ul>
  </section>
{/if}
