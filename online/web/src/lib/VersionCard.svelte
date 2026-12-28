<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "./api";
  import { t, i18n, tx } from "./i18n.svelte";
  import { toast } from "./ui.svelte";
  import { VERSION, BUILT, NEWS, newer, browserKind } from "./version";

  let server = $state<{ version: string; date: string } | null>(null);
  onMount(() => { api("GET", "/api/version").then((r) => { if (r?.version) server = r; }).catch(() => {}); });
  const news = $derived(i18n.lang === "de" ? NEWS.de : NEWS.en.map((en) => tx(en, en)));
  async function copy() {
    const text = `Obsydyn Online\nPage ${VERSION} (${BUILT})\nServer ${server ? `${server.version} (${server.date})` : "?"}\n${browserKind(navigator.userAgent)}`;
    try { await navigator.clipboard.writeText(text); toast(t("common.copied")); } catch { /* no clipboard: the figures are on screen */ }
  }
</script>

<section class="panel">
  <h2>{t("version.title")}</h2>
  <p class="quiet">{t("version.page")}: <span class="mono">{VERSION}</span></p>
  <p class="quiet">{t("version.server")}: <span class="mono">{server?.version ?? t("version.unknown")}</span></p>
  <p class="quiet">{t("version.built")}: <span class="mono">{BUILT}</span></p>
  {#if server && newer(server.version, VERSION)}
    <p role="status">{t("version.newer")}</p>
    <button class="btn small primary" onclick={() => location.reload()}>{t("version.reload")}</button>
  {/if}
  <h3>{t("version.news", { v: VERSION })}</h3>
  <ul class="quiet">{#each news as line}<li>{line}</li>{/each}</ul>
  <button class="btn small" onclick={copy}>{t("common.copy")}</button>
</section>
