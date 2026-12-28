<!-- "Anna has a new device": a calm line in the chat, and the one for your own account. -->
<script lang="ts">
  import { t } from "./i18n.svelte";
  import { app, friendOf } from "./state.svelte";
  import { ui } from "./ui.svelte";
  import { trust, dismiss } from "./trustui.svelte";

  let { who = [] }: { who?: string[] } = $props();
  const news = $derived(who.filter((u) => u !== trust.me && trust.book[u]?.fresh.length));
  const own = $derived(app.devices.filter((d) => trust.book[trust.me]?.fresh.includes(d.pub)));
  const nameOf = (u: string) => friendOf(u)?.displayName ?? app.groups.flatMap((g) => g.members).find((m) => m.id === u)?.displayName ?? "?";
</script>

{#if own.length}
  <div class="trust" role="status">
    <p>{t("trust.own", { device: own.map((d) => d.label).join(", ") })}</p>
    <button class="btn ghost" onclick={() => dismiss(trust.me)}>{t("trust.ok")}</button>
  </div>
{/if}
{#each news as u (u)}
  <div class="trust" role="status">
    <p>{t("trust.new", { name: nameOf(u) })}</p>
    {#if friendOf(u)}<button class="btn ghost" onclick={() => (ui.safety = u)}>{t("trust.compare")}</button>{/if}
    {#if !trust.book[u]?.held}<button class="btn ghost" onclick={() => dismiss(u)}>{t("trust.ok")}</button>{/if}
  </div>
{/each}

<style>
  .trust { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.6rem; margin: 0.4rem 0.6rem; padding: 0.55rem 0.8rem; border: 1px solid var(--line, rgb(255 255 255 / 0.14)); border-radius: 14px; font-size: 0.88rem; }
  p { margin: 0; flex: 1 1 14rem; }
</style>
