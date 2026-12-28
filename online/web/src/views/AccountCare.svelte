<script lang="ts">
  // In the profile: whether parents manage this account, the info page and reporting.
  import { app } from "../lib/state.svelte";
  import { t } from "../lib/i18n.svelte";
  import { manage } from "../lib/manage.svelte";
</script>

<section class="panel">
  {#if manage.st?.managed}
    <h2>{t("manage.banner")}</h2>
    <p class="hint">{t("manage.can")}</p>
  {:else}
    <h2>{t("info.title")}</h2>
  {/if}
  <div class="acts">
    <button class="btn small" onclick={() => (manage.info = true)}>{t("info.read")}</button>
    <button class="btn small" onclick={() => (manage.report = "pick")}>{t("report.open")}</button>
    {#if app.demo}<button class="btn small" onclick={() => (manage.preview = true)}>{t("demo.lock")}</button>{/if}
  </div>
</section>

<style>
  .acts { display: flex; flex-wrap: wrap; gap: 10px; }
</style>
