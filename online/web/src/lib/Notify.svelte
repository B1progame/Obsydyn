<script lang="ts">
  import { api, ApiError } from "./api";
  import { app } from "./state.svelte";
  import { t, errText } from "./i18n.svelte";
  import { toast, setNotify, syncPush, notifyWanted, notifyState, push, pushActive } from "./ui.svelte";
  import { desktop, deskTest, keepPrefs } from "./desknote";
  import { needsInstall, iosApp } from "./platform";
  import IosInstall from "./IosInstall.svelte";
  import Icon from "./Icon.svelte";

  let permission = $state(notifyState());
  let notify = $state(notifyWanted());
  $effect(() => {
    // someone may change the permission in the browser's or the phone's own settings while this page is open
    const check = () => { permission = notifyState(); notify = notifyWanted(); };
    addEventListener("focus", check);
    return () => removeEventListener("focus", check);
  });
  // setNotify asks for the permission before it waits for anything: iOS only allows that straight from a tap
  async function toggle() { notify = await setNotify(!notify); permission = notifyState(); }
  // Brave keeps Google's push service off unless asked; a page cannot open brave:// links, only name them
  let brave = $state(false);
  void (navigator as { brave?: { isBrave(): Promise<boolean> } }).brave?.isBrave().then((v) => (brave = v));
  const BRAVE_PAGE = "brave://settings/privacy";
  const copy = () => navigator.clipboard.writeText(BRAVE_PAGE).then(() => toast(t("common.copied"))).catch(() => toast(t("err.generic")));
  async function retry() { if (!(await syncPush(true))) toast(t("notify.still")); }
  async function test() {
    // without push the page shows it itself, the same way the real ones will appear
    if (desktop() && !pushActive()) return void toast(t((await deskTest(t("notify.testBody"))) ? "profile.notifyTestSent" : "notify.testFailed"));
    try { await api("POST", "/api/push/test"); toast(t("profile.notifyTestSent")); }
    catch (e) {
      const code = e instanceof ApiError ? e.code : "network";
      // the server has no subscription (any more): make it anew, so the next try works
      if (code === "not_subscribed" || code === "push_refused") { await syncPush(true); toast(t("notify.again")); }
      else toast(errText(code));
    }
  }

  // which kinds wake this device
  const KINDS = ["msg", "call", "party", "friend", "plan"] as const;
  let prefs = $state<{ off: string[]; names: boolean } | null>(null);
  $effect(() => {
    if (notify && !app.demo && !prefs) api("GET", "/api/push/prefs").then((p) => { prefs = p; keepPrefs(p); }).catch(() => {});
  });
  async function choose(off: string[], names: boolean) {
    const before = prefs;
    prefs = { off, names };
    keepPrefs(prefs);
    try { await api("PUT", "/api/push/prefs", { off, names }); }
    catch (e) { prefs = before; keepPrefs(before); toast(errText(e instanceof ApiError ? e.code : "network")); }
  }
</script>

{#if needsInstall()}
  <IosInstall />
{:else}
  <section class="panel notify">
    <h2>{t("profile.notify")}</h2>
    <p class="quiet">{t("profile.notifyHelp")}</p>
    {#if permission === "denied"}
      <p class="err">{t(iosApp() ? "ios.denied" : "profile.notifyBlocked")}</p>
    {:else if permission === "unsupported"}
      <p class="quiet">{t("profile.notifyUnsupported")}</p>
    {:else}
      {#if notify && push.failed && desktop()}
        <div class="open-only" role="status">
          <p><strong>{t("notify.openOnly")}</strong></p>
          <p class="quiet">{t("notify.why." + (brave && push.reason === "service" ? "brave" : push.reason || "service"))}</p>
          {#if brave && push.reason === "service"}
            <p class="path"><code>{BRAVE_PAGE}</code><button class="btn" onclick={copy}>{t("common.copy")}</button></p>
          {/if}
          <button class="btn" onclick={retry}>{t("notify.retry")}</button>
          <p class="hint">{t("notify.ringsWithout")}</p>
        </div>
      {:else if notify && push.failed}
        <p class="err" role="alert">{t("notify.failed")}</p>
        <button class="btn primary" onclick={() => syncPush(true)}>{t("notify.retry")}</button>
      {/if}
      <button class="btn" class:primary={iosApp() && !notify} aria-pressed={notify} onclick={toggle}><Icon name="bell" />{t(notify ? "profile.notifyOff" : "profile.notifyOn")}</button>
      {#if notify && !app.demo}<button class="btn" onclick={test}>{t("profile.notifyTest")}</button>{/if}
      {#if notify && prefs}
        {#each KINDS as k (k)}
          <label class="toggle"><span>{t("notify." + k)}</span><input type="checkbox" role="switch" checked={!prefs.off.includes(k)} onchange={(e) => choose(e.currentTarget.checked ? prefs!.off.filter((x) => x !== k) : [...prefs!.off, k], prefs!.names)} /></label>
        {/each}
        <label class="toggle"><span>{t("notify.names")}<small class="hint">{t("notify.namesHint")}</small></span><input type="checkbox" role="switch" checked={prefs.names} onchange={(e) => choose(prefs!.off, e.currentTarget.checked)} /></label>
      {/if}
    {/if}
    <!-- how it arrives: the title is the person, unless names are switched off -->
    <div class="look" role="group" aria-label={t("preview.title")}>
      <p class="hint">{t("preview.title")}</p>
      {#each [t("preview.call"), t("banner.msg")] as line, i}
        <div class="look-note">
          <img src="/icon-192.png" alt="" width="38" height="38" />
          <span>
            <span class="look-top"><strong>{prefs && !prefs.names ? "Obsydyn Online" : i ? "Mia" : "Jonas"}</strong><time>{t("banner.now")}</time></span>
            <span>{line}</span>
            <small>{t("preview.from")}</small>
          </span>
        </div>
      {/each}
    </div>
    {#if iosApp()}
      <p class="hint">{t("notify.iosLimits")}</p>
      <details class="iphone">
        <summary>{t("iphone.title")}</summary>
        <p>{t("iphone.path")}</p>
        <ul><li>{t("iphone.banner")}</li><li>{t("iphone.alerts")}</li><li>{t("iphone.sound")}</li><li>{t("iphone.badge")}</li></ul>
      </details>
    {/if}
  </section>
{/if}

<style>
  .open-only { display: grid; gap: 8px; justify-items: start; padding: 14px 16px; border-radius: 18px; background: var(--well); box-shadow: var(--shine); }
  .open-only p { margin: 0; }
  .path { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .path code { user-select: all; overflow-wrap: anywhere; }
  .look { display: grid; gap: 8px; }
  .look-note { display: flex; align-items: center; gap: 12px; padding: 11px 14px; border-radius: 22px; background: var(--well); box-shadow: var(--shine); min-width: 0; }
  .look-note img { flex: none; border-radius: 10px; }
  .look-note > span { display: grid; flex: 1; min-width: 0; font-size: 0.88rem; line-height: 1.35; }
  .look-top { display: flex; align-items: baseline; gap: 8px; }
  .look-top strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .look-top time, .look-note small { font-size: 0.73rem; color: var(--dim); }
  .iphone summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; color: var(--accent); font-weight: 600; font-size: 0.92rem; }
  .iphone p { font-weight: 600; font-size: 0.9rem; }
  .iphone ul { margin: 8px 0 0; padding-left: 18px; display: grid; gap: 6px; font-size: 0.88rem; color: var(--muted); }
</style>
