<!-- The numbers were compared and have changed since: ask before the next message is sealed. -->
<script lang="ts">
  import Sheet from "./Sheet.svelte";
  import { t } from "./i18n.svelte";
  import { friendOf } from "./state.svelte";
  import { untrack } from "svelte";
  import { ui } from "./ui.svelte";
  import { route } from "./route.svelte";
  import { trust } from "./trustui.svelte";

  // Back, or any other way off the page, is a "do not send": the question never stands over another chat
  let at = "";
  $effect(() => {
    const here = route.name + "/" + route.id;
    untrack(() => { if (at && here !== at && trust.ask) { ui.safety = ""; trust.ask.answer(false); } at = here; });
  });
  // a button holds the focus, not the sheet: a sheet that only scrolls while the keyboard is up loses it again
  const first = (node: HTMLButtonElement) => { setTimeout(() => node.focus({ preventScroll: true })); };
  const names = $derived((trust.ask?.who ?? []).map((u) => friendOf(u)?.displayName ?? "?").join(", "));
</script>

{#if trust.ask && !ui.safety}
  <Sheet title={t("trust.askTitle")} onclose={() => trust.ask?.answer(false)}>
    <p>{t("trust.ask", { name: names })}</p>
    <button class="btn primary" use:first onclick={() => (ui.safety = trust.ask!.who[0])}>{t("trust.compare")}</button>
    <button class="btn" onclick={() => trust.ask?.answer(true)}>{t("trust.send")}</button>
    <button class="btn ghost" onclick={() => trust.ask?.answer(false)}>{t("trust.hold")}</button>
  </Sheet>
{/if}
