<script lang="ts">
  // On a device that is new: why there is nothing older here, and how it gets here from another device.
  import { app, myKey, refreshDevices } from "./state.svelte";
  import { api } from "./api";
  import { t, when } from "./i18n.svelte";
  import { b64url, shortCheck } from "./crypto";
  import { hist, myAsk, offered, olderDevices, ask, cancel, putAway, oldFiles } from "./history.svelte";
  import { media, mediaStore, load } from "./media/media.svelte";
  import Icon from "./Icon.svelte";

  const waiting = $derived.by(() => { void hist.noted; const a = myAsk(); return a && localStorage.getItem("hist-off:" + app.deviceId) === null ? a : undefined; });
  const offer = $derived.by(() => { void hist.noted; return offered(); });
  const empty = $derived(!Object.values(app.convs).some((l) => l.length) && !Object.keys(app.last).length);

  // the files of what came over, that are not on this device yet
  let missing = $state<ReturnType<typeof oldFiles>>([]);
  let asked = $state(false);
  $effect(() => {
    if (!hist.got) return void ((missing = []), (asked = false));
    void media.states;
    void (async () => {
      const out: typeof missing = [];
      for (const f of oldFiles()) if (!(await mediaStore.get(f.item.id).catch(() => undefined))?.done) out.push(f);
      missing = out;
    })();
  });
  const mb = $derived(Math.max(0.1, missing.reduce((n, f) => n + f.item.size, 0) / 1e6).toFixed(1));
  const fetchFiles = () => { asked = true; for (const f of missing) load(f.conv, f.msg, f.item); };

  // the icon was removed and put back: the entry of before stays in the list. Asked, never removed by itself.
  let keep = $state(false);
  const stale = $derived.by(() => {
    const me = app.devices.find((d) => d.id === app.deviceId);
    return hist.got && !keep && me ? olderDevices().find((d) => d.label === me.label && d.id !== hist.got!.from && (d.last_seen ?? 0) < (me.created_at ?? 0)) : undefined;
  });
  const remove = async (id: string) => { await api("DELETE", "/api/devices/" + id).catch(() => {}); await refreshDevices().catch(() => {}); };
</script>

{#if hist.got || hist.receiving || waiting || offer}
  <section class="panel history" aria-live="polite">
    {#if hist.got}
      <h2><Icon name="chat" />{t("hist.title")}</h2>
      <p>{hist.got.messages ? t("hist.done", { n: hist.got.messages }) : t("hist.nothing")}</p>
      {#if missing.length}
        <p class="quiet">{t("hist.files", { n: missing.length, mb })}</p>
        {#if !asked}<button class="btn" onclick={fetchFiles}>{t("hist.filesGet", { mb })}</button>{/if}
      {/if}
      {#if stale}
        <p>{t("hist.stale", { device: stale.label, when: stale.last_seen ? when(stale.last_seen) : "?" })}</p>
        <div class="h-acts"><button class="btn danger" onclick={() => remove(stale!.id)}>{t("profile.revoke")}</button><button class="btn" onclick={() => (keep = true)}>{t("hist.keep")}</button></div>
      {/if}
      <button class="btn primary" onclick={putAway}>{t("hist.ok")}</button>
    {:else if hist.receiving}
      <h2><Icon name="chat" />{t("hist.receiving")}</h2>
      <progress max={hist.receiving.total} value={hist.receiving.done}></progress>
    {:else if waiting}
      <h2><Icon name="chat" />{t(waiting.state === "denied" ? "hist.denied" : waiting.state === "open" ? "hist.waiting" : "hist.coming")}</h2>
      {#if waiting.state === "denied"}
        <div class="h-acts"><button class="btn primary" onclick={ask}>{t("hist.again")}</button><button class="btn" onclick={cancel}>{t("hist.later")}</button></div>
      {:else}
        <p>{t(waiting.state === "open" ? "hist.open" : "hist.comingText")}</p>
        {#if waiting.state === "open"}
          <p class="quiet">{t("hist.code")}</p>
          <p class="bignumber mono">{shortCheck(b64url(myKey().pub))}</p>
        {/if}
        <button class="btn" onclick={cancel}>{t("hist.cancel")}</button>
      {/if}
    {:else}
      <h2><Icon name="chat" />{t("hist.title")}</h2>
      <p>{t(empty ? "hist.whyEmpty" : "hist.whyOlder")}</p>
      <div class="h-acts"><button class="btn primary" onclick={ask}>{t("hist.get")}</button><button class="btn" onclick={putAway}>{t("hist.later")}</button></div>
      <p class="quiet">{t("hist.reach", { days: app.retentionDays })}</p>
    {/if}
  </section>
{/if}

<style>
  .history { display: flex; flex-direction: column; align-items: stretch; gap: 12px; text-align: start; }
  h2 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 1.1rem; }
  p { margin: 0; line-height: 1.5; }
  .h-acts { display: flex; flex-wrap: wrap; gap: 10px; }
  .h-acts .btn { flex: 1 1 220px; }
  progress { width: 100%; }
</style>
