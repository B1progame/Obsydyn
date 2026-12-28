<script lang="ts">
  // The owner's page: reports, and the way out when a parents' PC or PIN is lost.
  import { onMount } from "svelte";
  import { t, when } from "../lib/i18n.svelte";
  import { api } from "../lib/api";

  let reports = $state<any[]>([]);
  let managed = $state<any[]>([]);
  async function load() {
    reports = (await api<{ reports: any[] }>("GET", "/api/admin/reports")).reports ?? [];
    managed = (await api<{ managed: any[] }>("GET", "/api/admin/managed")).managed ?? [];
  }
  onMount(() => { load().catch(() => {}); });
  async function done(id: string) { await api("DELETE", "/api/admin/reports/" + id).catch(() => {}); await load().catch(() => {}); }
  async function release(id: string, name: string) {
    if (!confirm(t("owner.releaseConfirm", { name }))) return;
    await api("DELETE", "/api/admin/managed/" + id).catch(() => {}); await load().catch(() => {});
  }
</script>

<section class="panel">
  <h2>{t("owner.reports")}</h2>
  {#if !reports.length}<p class="hint">{t("owner.noReports")}</p>{/if}
  {#each reports as r (r.id)}
    <div class="rep">
      <b>@{r.reporter} → @{r.target}</b>
      <span class="hint">{t("report.r." + r.reason)} · {when(r.at)}</span>
      {#if r.note}<p>{r.note}</p>{/if}
      {#each r.messages as m}<blockquote><small>{m.mine ? "@" + r.reporter : "@" + r.target}</small> {m.text}</blockquote>{/each}
      <button class="btn small" onclick={() => done(r.id)}>{t("owner.done")}</button>
    </div>
  {/each}
  {#if reports.some((r) => r.messages.length)}<p class="hint">{t("owner.unproven")}</p>{/if}
</section>

<section class="panel">
  <h2>{t("owner.managed")}</h2>
  <p class="hint">{t("owner.managedHelp")}</p>
  {#each managed as m (m.id)}
    <div class="row-item compact"><span class="meta"><b>{m.displayName}</b><span>@{m.username} · {m.pc}</span></span><button class="btn small" onclick={() => release(m.id, m.displayName)}>{t("owner.release")}</button></div>
  {/each}
</section>

<style>
  .rep { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; padding: 12px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); }
  p, blockquote { margin: 0; overflow-wrap: anywhere; }
  blockquote { padding-left: 12px; border-left: 2px solid rgba(255, 255, 255, 0.2); }
</style>
