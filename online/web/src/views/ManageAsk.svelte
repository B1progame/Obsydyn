<script lang="ts">
  // The app on a PC asked to manage this account: only the account itself can say yes.
  import { t } from "../lib/i18n.svelte";
  import { manage, answerOffer } from "../lib/manage.svelte";
  import Sheet from "../lib/Sheet.svelte";

  let later = $state("");
  let busy = $state(false);
  const offer = $derived(manage.st?.offer && !manage.st.offer.here && manage.st.offer.id !== later ? manage.st.offer : null);
  async function answer(yes: boolean) {
    busy = true;
    await answerOffer(yes).catch(() => {});
    busy = false;
  }
</script>

{#if offer}
  <Sheet title={t("manage.askTitle")} onclose={() => (later = offer.id)}>
    <p>{t("manage.ask", { pc: offer.pc })}</p>
    <ul>
      <li>{t("manage.can")}</li>
      <li>{t("manage.sees")}</li>
      <li>{t("manage.cannot")}</li>
      <li>{t("manage.undo")}</li>
    </ul>
    <p class="hint">{t("manage.stranger")}</p>
    <button class="btn primary" disabled={busy} onclick={() => answer(true)}>{t("manage.yes")}</button>
    <button class="btn" disabled={busy} onclick={() => answer(false)}>{t("manage.no")}</button>
  </Sheet>
{/if}

<style>
  ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; line-height: 1.45; }
</style>
