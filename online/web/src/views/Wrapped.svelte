<script lang="ts">
  // #/wrapped: the person's own year, sent sealed by their PC. Loaded only when opened.
  import { onMount } from "svelte";
  import { extras, loadPcs } from "../lib/extras.svelte";
  import { app } from "../lib/state.svelte";
  import { t } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import { go, route } from "../lib/route.svelte";
  import { fromPcs } from "../lib/wrapped/data";
  import Story from "../lib/wrapped/Story.svelte";
  import Icon from "../lib/Icon.svelte";
  import Empty from "../lib/Empty.svelte";
  import Skeleton from "../lib/Skeleton.svelte";

  const found = $derived(fromPcs(extras.pcs));
  let closed = $state(false);
  let asked = $state(false);
  onMount(() => { loadPcs().catch(() => toast(t("err.generic"))).finally(() => (asked = true)); });
  function close() { closed = true; go(route.from); }
</script>

<div class="stack wrapped-page">
  <a class="btn small back" href="#/games"><Icon name="back" />{t("nav.games")}</a>
  <h1 class="page-title">Wrapped</h1>
  {#if found.state === "ok"}
    <section class="panel">
      <p>{t("wr.sub")}</p>
      <button class="btn primary" onclick={() => (closed = false)}>{t("wr.open")}</button>
    </section>
    {#if !closed}<Story years={found.years} name={app.user?.displayName ?? ""} onclose={close} />{/if}
  {:else if !extras.pcsLoaded && !asked}<Skeleton rows={3} />
  {:else}
    <section class="panel">
      <Empty icon={found.state === "nodata" ? "clock" : "pc"} text={t("wr.empty." + found.state)} />
      <p class="quiet">{t("wr.empty." + found.state + ".how")}</p>
    </section>
  {/if}
</div>
