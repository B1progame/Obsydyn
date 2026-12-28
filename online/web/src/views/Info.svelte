<script lang="ts">
  // Who runs this, what is stored, what parents can do, what nobody can read, and where to get help.
  // Every sentence has to match the code; raise INFO_VERSION in manage.svelte.ts when one changes.
  import { onMount } from "svelte";
  import { app } from "../lib/state.svelte";
  import { t } from "../lib/i18n.svelte";
  import { api } from "../lib/api";
  import { manage, closeInfo } from "../lib/manage.svelte";
  import Sheet from "../lib/Sheet.svelte";

  let server = $state("");
  onMount(() => { api<{ name: string }>("GET", "/api/server-info").then((r) => (server = r.name)).catch(() => {}); });
  const st = $derived(manage.st);
  const parts = $derived([st?.calls && "manage.part.calls", st?.friends && "manage.part.friends", st?.groups && "manage.part.groups"].filter(Boolean) as string[]);
</script>

<Sheet title={t("info.title")} onclose={closeInfo}>
  <div class="info">
    {#if st?.managed}
      <section class="mine">
        <h3>{t("manage.banner")}</h3>
        <p>{t("manage.can")}</p>
        <p>{t("manage.sees")}</p>
        <p>{t("manage.cannot")}</p>
        <p>{t("manage.undo")}</p>
        {#if parts.length}<p><b>{t("manage.lockedNow")}</b> {parts.map((p) => t(p)).join(", ")}</p>{/if}
      </section>
    {/if}
    <h3>{t("info.who")}</h3>
    <p>{t("info.whoText", { server: server || "Obsydyn Online" })}</p>
    <h3>{t("info.stored")}</h3>
    <p>{t("info.storedAccount")}</p>
    <p>{t("info.storedChats", { days: app.retentionDays })}</p>
    <p>{t("info.storedReports")}</p>
    <h3>{t("info.secret")}</h3>
    <p>{t("info.secretText")}</p>
    <p>{t("info.secretLimit")}</p>
    {#if !st?.managed}
      <h3>{t("info.parents")}</h3>
      <p>{t("info.parentsText")}</p>
    {/if}
    <h3>{t("info.trouble")}</h3>
    <p>{t("info.troubleText")}</p>
    <p>{t("info.help")}</p>
    <h3>{t("info.change")}</h3>
    <p>{t("info.changeText")}</p>
  </div>
  <button class="btn" onclick={() => { closeInfo(); manage.report = "pick"; }}>{t("report.open")}</button>
  <button class="btn primary" onclick={closeInfo}>{t("info.ok")}</button>
</Sheet>

<style>
  .info { display: flex; flex-direction: column; gap: 8px; line-height: 1.5; }
  h3 { margin: 10px 0 0; }
  p { margin: 0; }
  .mine { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border-radius: 18px; background: rgba(255, 255, 255, 0.07); }
  .mine h3 { margin: 0; }
</style>
