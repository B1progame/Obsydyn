<script lang="ts">
  // What someone sees who is signed in but not through yet: waiting for the owner, or a new device.
  import { onMount } from "svelte";
  import { app, myKey, checkAccess, logout, restoreBackup, resetDevices, withdraw, askAgain } from "../lib/state.svelte";
  import { t, errText, when } from "../lib/i18n.svelte";
  import { ApiError } from "../lib/api";
  import { b64url, shortCheck } from "../lib/crypto";
  import Icon from "../lib/Icon.svelte";
  import Gem from "../lib/Gem.svelte";

  let code = $state("");
  let error = $state("");
  let busy = $state(false);
  const newDevice = $derived(app.status !== "waiting" && app.status !== "declined");
  const trusted = $derived(app.devices.filter((d) => d.approved === 1 && d.id !== app.deviceId)
    .sort((a, b) => Number(b.online) - Number(a.online) || (b.last_seen ?? 0) - (a.last_seen ?? 0)));
  const look = () => checkAccess().catch(() => {});
  onMount(() => {
    let last = Date.now();
    // a waiting device is told by push (below); the slow round is for when that did not arrive
    // a hidden page asks nothing (it looks at once when it comes back), and a long wait asks more slowly
    const since = Date.now();
    const iv = setInterval(() => { if (document.visibilityState === "visible" && Date.now() - last >= (listening && newDevice ? 15000 : Date.now() - since > 120_000 ? 15000 : 4000) - 100) { last = Date.now(); look(); } }, 1000);
    return () => clearInterval(iv);
  });
  let listening = false;
  // the server only ever says "look again" here; what is allowed is still decided by the answer to that look
  $effect(() => {
    if (!newDevice || app.demo) return;
    let socket: WebSocket, timer: ReturnType<typeof setTimeout>, over = false;
    const connect = () => {
      socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/devices/wait");
      socket.onopen = () => { listening = true; look(); };
      socket.onmessage = (e) => { if (String(e.data).includes("recheck")) look(); };
      socket.onclose = () => { listening = false; if (!over) timer = setTimeout(connect, 8000); };
    };
    connect();
    return () => { over = true; listening = false; clearTimeout(timer); socket.close(); };
  });
  const back = () => { if (document.visibilityState === "visible") look(); };
  async function run(job: () => Promise<unknown>) {
    error = ""; busy = true;
    try { await job(); } catch (e) { error = errText(e instanceof ApiError ? e.code : "bad_recovery"); } finally { busy = false; }
  }
  const restore = (e: Event) => { e.preventDefault(); run(() => restoreBackup(code)); };
  const reset = () => { if (confirm(t("gate.resetConfirm"))) run(resetDevices); };
  const remove = () => { if (confirm(t("gate.withdrawConfirm"))) run(withdraw); };
</script>

<svelte:document onvisibilitychange={back} />

<div class="auth">
  <main class="auth-main">
    <div class="auth-logo gate-gem breathe" role="img" aria-label="Obsydyn"><Gem size="100%" live wave={app.status === "waiting" || app.status === "approved"} /></div>
    <!-- a new device: the number to compare stands right under the stone -->
    {#if app.status !== "waiting" && app.status !== "declined"}<p class="bignumber mono">{shortCheck(b64url(myKey().pub))}</p>{/if}
    <section class="auth-card glass">
      {#if app.status === "waiting"}
        <h1>{t("gate.waiting")}</h1>
        <p class="quiet">{t("gate.waitingText", { name: app.user?.displayName ?? "" })}</p>
        <button class="btn" disabled={busy} onclick={remove}>{t("gate.withdraw")}</button>
      {:else if app.status === "declined"}
        <h1>{t("gate.declined")}</h1>
        <p class="quiet">{Date.now() < app.retryAt ? t("gate.declinedText", { when: when(app.retryAt) }) : t("gate.declinedAgain")}</p>
        <button class="btn primary" disabled={busy || Date.now() < app.retryAt} onclick={() => run(askAgain)}>{t("gate.again")}</button>
      {:else}
        <h1>{t("gate.device")}</h1>
        <p class="quiet">{t("gate.deviceText")}</p>
        <ol class="steps">
          <li>
            <span>{t("gate.step1")}</span>
            {#if trusted.length}
              <ul class="gate-devices">
                {#each trusted as d (d.id)}
                  <li><Icon name="key" /><span class="meta"><b>{d.label}</b><span>{#if d.online}<i class="led on" aria-hidden="true"></i>{t("gate.online")}{:else if d.last_seen}{t("gate.seen", { when: when(d.last_seen) })}{:else}{t("gate.unseen")}{/if}</span></span></li>
                {/each}
              </ul>
            {/if}
          </li>
          <li><span>{t("gate.step2")}</span> <b>{t("gate.path")}</b></li>
          <li><span>{t("gate.step3")}</span></li>
        </ol>
        <p class="gate-auto" role="status">{t("gate.auto")}</p>
        <form class="stack" onsubmit={restore}>
          <div class="field"><label for="rc">{t("gate.recovery")}</label><input id="rc" class="input mono" bind:value={code} autocomplete="off" spellcheck="false" /></div>
          <button class="btn" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length < 24}>{t("gate.restore")}</button>
        </form>
        <details class="gate-lost">
          <summary>{t("gate.lost")}</summary>
          <p class="quiet">{t("gate.lostText")}</p>
          <button class="btn small danger" disabled={busy} onclick={reset}>{t("gate.reset")}</button>
        </details>
      {/if}
      {#if app.status !== "declined"}
        <p class="hint">{t("play.wait")}</p>
        <div class="pair wait-games"><a class="btn play-link" href="#/play/flow">Flow</a><a class="btn play-link" href="#/play/orbit">Orbit</a><a class="btn play-link" href="#/play/pendel">{t("pendel.name")}</a><a class="btn play-link" href="#/play/jet">Redline</a></div>
      {/if}
      {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
    </section>
    <button class="btn auth-demo" onclick={logout} disabled={app.leaving}><Icon name="out" />{t("profile.signOut")}</button>
  </main>
</div>
