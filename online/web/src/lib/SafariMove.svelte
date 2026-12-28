<script lang="ts">
  // The Home Screen app is silenced in the background; Safari usually goes on. This offers the way there,
  // and in Safari says how the microphone question can be answered once and for all.
  import Icon from "./Icon.svelte";
  import { t } from "./i18n.svelte";
  import { iosApp, isIos, isStandalone } from "./platform";
  import { movingOut, party } from "./party.svelte";

  /** inParty: the running party moves over */
  let { inParty = false }: { inParty?: boolean } = $props();
  const here = location.origin;
  const href = $derived("x-safari-" + here + "/#/party" + (inParty && party.id ? "/" + party.id : ""));
</script>

{#if iosApp()}
  <div class="safari-move">
    <p class="hint">{t(inParty ? "safari.partyWhy" : "safari.why")}</p>
    <!-- a plain link would stay inside the web app; this address form is answered by Safari -->
    <a class="btn small" {href} onclick={() => inParty && movingOut()}><Icon name="globe" />{t(inParty ? "safari.go" : "safari.open")}</a>
  </div>
{:else if isIos() && !isStandalone()}
  <p class="hint safari-allow">{t("safari.allow")}</p>
{/if}

<style>
  .safari-move { display: grid; gap: 8px; justify-items: center; text-align: center; margin-top: 14px; }
  .safari-allow { text-align: center; margin-top: 14px; }
</style>
