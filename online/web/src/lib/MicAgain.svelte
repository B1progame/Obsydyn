<script lang="ts">
  // iPhone: the system kept the microphone. Only a tap may ask for it again, so here is one.
  import Icon from "./Icon.svelte";
  import { t } from "./i18n.svelte";
  let { onclick }: { onclick: () => unknown } = $props();
  let busy = $state(false);
  async function tap() {
    if (busy) return;
    busy = true;
    try { await onclick(); } finally { busy = false; }
  }
</script>

<button class="btn primary mic-again" disabled={busy} onclick={tap}><Icon name="mic" />{t("mic.again")}</button>

<style>
  .mic-again { align-self: center; justify-self: center; pointer-events: auto; }
</style>
