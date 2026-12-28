<script lang="ts">
  // the owner's view of what this costs and where it stops (worker/src/relay.ts counts it)
  import { onMount } from "svelte";
  import { api } from "./api";
  import { t, i18n } from "./i18n.svelte";

  type Costs = { relay: { configured: boolean; limitGb: number; usedGb: number; todayGb: number }; requestsToday: number; requestsFree: number; writesToday?: number; writesFree?: number; dbBytes?: number; dbFree?: number; warn?: boolean };
  let c = $state<Costs | null>(null);
  onMount(() => { api("GET", "/api/admin/costs").then((r) => { if (r?.relay) c = r; }).catch(() => {}); });
  const n = (v: number, digits = 0) => v.toLocaleString(i18n.lang, { maximumFractionDigits: digits });
</script>

{#if c}
<section class="panel">
  <h2>{t("costs.title")}</h2>
  <p><b>{t("costs.today")}</b></p>
  <p class="quiet">{t("costs.requests", { n: n(c.requestsToday), max: n(c.requestsFree) })}</p>
  {#if c.writesFree}
    <p class="quiet">{t("costs.writes", { n: n(c.writesToday ?? 0), max: n(c.writesFree) })}</p>
    {#if c.dbBytes}<p class="quiet">{t("costs.db", { used: n(c.dbBytes / 1048576), max: n((c.dbFree ?? 0) / 1048576) })}</p>{/if}
    {#if c.warn}<p role="alert"><b>{t("costs.warn")}</b></p>{/if}
  {/if}
  {#if !c.relay.configured}<p class="quiet">{t("costs.noRelay")}</p>
  {:else if !c.relay.limitGb}<p class="quiet">{t("costs.relayOff")}</p>
  {:else}
    <p class="quiet">{t("costs.relay", { used: n(c.relay.usedGb, 1), max: n(c.relay.limitGb) })}</p>
    <meter min="0" max={c.relay.limitGb} value={c.relay.usedGb} aria-label={t("costs.title")}></meter>
    <p class="quiet">{t("costs.relayHelp")}</p>
  {/if}
  <p class="quiet">{t("costs.free")}</p>
</section>
{/if}
