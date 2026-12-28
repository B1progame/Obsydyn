<script lang="ts">
  // On every page of an approved device: another device of this account asks to be let in.
  // Nothing happens by itself: the person compares the number and decides.
  import { app, refreshDevices } from "./state.svelte";
  import { api, ApiError } from "./api";
  import { t, errText } from "./i18n.svelte";
  import { toast } from "./ui.svelte";
  import { shortCheck } from "./crypto";
  import { offerTo } from "./history.svelte";
  import Sheet from "./Sheet.svelte";
  import Icon from "./Icon.svelte";

  /** closed without an answer: not asked again until the page is opened anew; Settings still lists it */
  let later = $state<string[]>([]);
  let busy = $state(false);
  let armed = $state("");
  const waiting = $derived(app.devices.find((d) => d.approved === 0 && !later.includes(d.id)));

  // a tap meant for the page underneath must not approve anything
  $effect(() => {
    const id = waiting?.id;
    if (!id) return;
    const timer = setTimeout(() => (armed = id), 900);
    return () => clearTimeout(timer);
  });

  async function answer(job: () => Promise<unknown>, done: string) {
    busy = true;
    try { await job(); await refreshDevices(); toast(t(done)); }
    catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); await refreshDevices().catch(() => {}); }
    finally { busy = false; }
  }
  // right after the yes: one tap gives the new device the history too
  const approve = (id: string) => answer(async () => { await api("POST", "/api/devices/approve", { id }); await refreshDevices(); void offerTo(id).catch(() => {}); }, "ask.done");
  const refuse = (id: string) => { if (confirm(t("ask.refuseConfirm"))) answer(() => api("DELETE", "/api/devices/" + id), "ask.refused"); };
  // a push may have been missed while this tab slept
  const look = () => { if (document.visibilityState === "visible" && !app.demo) refreshDevices().catch(() => {}); };
</script>

<svelte:document onvisibilitychange={look} />

{#if waiting}
  {#key waiting.id}
    <Sheet title={t("ask.title")} onclose={() => (later = [...later, waiting.id])}>
      <div class="ask">
        <p>{t("ask.text", { label: waiting.label })}</p>
        <p class="bignumber mono">{shortCheck(waiting.pub)}</p>
        <p class="quiet">{t("ask.compare")}</p>
        <button class="btn primary big" disabled={busy || armed !== waiting.id} onclick={() => approve(waiting.id)}><Icon name="key" />{t("ask.confirm")}</button>
        <button class="btn danger" disabled={busy} onclick={() => refuse(waiting.id)}>{t("ask.notMe")}</button>
      </div>
    </Sheet>
  {/key}
{/if}
