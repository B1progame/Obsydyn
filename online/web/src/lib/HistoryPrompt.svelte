<script lang="ts">
  // On the device that has the messages: another one of mine wants them. Nothing goes without a yes, and the
  // code has to be the one the other device shows.
  import { app } from "./state.svelte";
  import { t } from "./i18n.svelte";
  import { shortCheck } from "./crypto";
  import { hist, answer } from "./history.svelte";
  import Sheet from "./Sheet.svelte";
  import Icon from "./Icon.svelte";

  const device = $derived(hist.question && app.devices.find((d) => d.id === hist.question!.device && d.approved !== 0));
  // another question comes first; and a tap meant for the page underneath must not send anything
  const busy = $derived(app.devices.some((d) => d.approved === 0));
  let armed = $state("");
  $effect(() => {
    const id = device && !busy ? device.id : "";
    if (!id) return;
    const timer = setTimeout(() => (armed = id), 900);
    return () => { clearTimeout(timer); armed = ""; };
  });
  let later = $state("");
</script>

{#if device && !busy && later !== hist.question?.id + device.id}
  {#key device.id}
    <Sheet title={t("hist.askTitle")} onclose={() => (hist.question?.offer ? answer(false) : (later = hist.question!.id + device!.id))}>
      <div class="ask hist-ask">
        <p>{t(hist.question!.offer ? "hist.offerText" : "hist.askText", { device: device.label })}</p>
        <p class="bignumber mono">{shortCheck(device.pub)}</p>
        <p class="quiet">{t("hist.compare")}</p>
        <p class="quiet">{t("hist.reach", { days: app.retentionDays })}</p>
        <button class="btn primary big" disabled={armed !== device.id} onclick={() => answer(true)}><Icon name="send" />{t("hist.send")}</button>
        <button class="btn" onclick={() => answer(false)}>{t(hist.question!.offer ? "hist.later" : "hist.no")}</button>
      </div>
    </Sheet>
  {/key}
{:else if hist.sending}
  <div class="hist-bar" role="status">
    <span>{t("hist.sending")}</span>
    <progress max={hist.sending.total || 1} value={hist.sending.done}></progress>
  </div>
{/if}

<style>
  .hist-ask { display: flex; flex-direction: column; gap: 12px; }
  .hist-ask p { margin: 0; line-height: 1.5; }
  .hist-bar { position: fixed; z-index: 60; inset-inline: 16px; bottom: calc(96px + env(safe-area-inset-bottom)); max-width: 360px; margin-inline: auto; display: flex; flex-direction: column; gap: 8px; padding: 14px 18px; border-radius: 18px; background: rgba(24, 24, 32, 0.94); border: 1px solid rgba(255, 255, 255, 0.1); }
  .hist-bar progress { width: 100%; }
</style>
