<script lang="ts">
  // Signs this browser in without a passkey or pop-up: it shows a code (and on a PC its QR code), a signed-in
  // device confirms it. Obsydyn Lite shows it at once.
  import { onDestroy, untrack } from "svelte";
  import { codeStart, codeDone } from "./state.svelte";
  import { ApiError } from "./api";
  import { t, errText } from "./i18n.svelte";
  import { inLite, iosApp } from "./platform";
  import { toast } from "./ui.svelte";
  import Icon from "./Icon.svelte";
  import BrandMark from "./BrandMark.svelte";
  import QrCode from "./QrCode.svelte";

  /** Google does its sign-in in Safari (or, for Obsydyn Lite, in the normal browser), which then confirms this code */
  let { google = false, auto = false }: { google?: boolean; auto?: boolean } = $props();

  let code = $state<{ deviceCode: string; userCode: string; check: string; until: number } | null>(null);
  let busy = $state(false);
  let error = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;

  const app = iosApp(), lite = inLite();
  const link = $derived(code ? `${location.origin}/#/link/${code.userCode}` : "");
  const copy = () => navigator.clipboard.writeText(link).then(() => toast(t("code.copied"))).catch(() => {});
  // a phone cannot scan its own screen
  const qr = !app && (lite || !matchMedia("(pointer: coarse) and (max-width: 700px)").matches);
  const self = lite && untrack(() => auto);
  /** a hidden window stops asking for new codes after this long */
  const AWAY = 5 * 60_000;
  let hiddenSince = document.hidden ? Date.now() : 0, resting = false, gone = false;
  const stop = () => { clearTimeout(timer); code = null; };
  onDestroy(() => { gone = true; stop(); });

  async function start(browser = false) {
    error = ""; busy = true; resting = false;
    try {
      const r = await codeStart();
      if (gone) return;
      clearTimeout(timer);
      code = { ...r, until: Date.now() + r.expiresIn * 1000 };
      wait();
      // Lite hands every new window to the normal browser; the button below does the same if this one is blocked
      if (browser && lite) window.open(`${location.origin}/#/link/${r.userCode}`, "_blank", "noopener");
    } catch (e) { error = errText(e instanceof ApiError ? e.code : "generic"); }
    busy = false;
  }
  /** an old code is replaced quietly; nobody is there to see it in a long hidden window */
  function renew() {
    stop();
    if (hiddenSince && Date.now() - hiddenSince > AWAY) resting = true;
    else start();
  }
  function seen() {
    hiddenSince = document.hidden ? Date.now() : 0;
    if (!document.hidden && resting) start();
  }
  function wait() {
    const mine = code;
    timer = setTimeout(async () => {
      if (!mine || code !== mine) return;
      try { if (await codeDone(mine.deviceCode)) return; }
      catch (e) {
        const why = e instanceof ApiError ? e.code : "";
        // no network for a moment (the phone was away) is no reason to give up
        if (why === "access_denied") { stop(); error = t("code.denied"); return; }
        if (why === "expired_token") return renew();
      }
      if (code !== mine) return;
      if (Date.now() > mine.until) return renew();
      wait();
    }, 3000);
  }
  if (self) start();
</script>

<svelte:document onvisibilitychange={seen} />

{#if code}
  <div class="code-in" class:qr {@attach (el) => el.scrollIntoView({ block: "nearest" })}>
    {#if qr}
      <h2>{t("qr.scan")}</h2>
      <QrCode text={link} label={t("qr.label")} />
      <div class="said">
        <p class="bignumber mono">{code.userCode}</p>
        <p class="hint">{t("code.check")}: <b class="mono">{code.check}</b></p>
        <p class="hint where">{t("qr.where")}</p>
        {#if lite}<a class="btn primary big" href={link} target="_blank" rel="noopener">{t("code.browser")}</a>{/if}
        {#if lite && google}<a class="provider google" href={link} target="_blank" rel="noopener"><BrandMark name="google" /><span>{t("auth.with", { name: "Google" })}</span></a>{/if}
        <p class="hint" role="status">{t("code.wait")}</p>
        {#if !self}<button class="btn" onclick={stop}>{t("code.cancel")}</button>{/if}
      </div>
    {:else}
      <h2>{t("code.title")}</h2>
      <p class="bignumber mono">{code.userCode}</p>
      {#if app}
        <!-- a plain link would stay inside the web app; this address form is answered by Safari -->
        <a class="btn primary big" href={"x-safari-" + link}>{t("code.safari")}</a>
        <button class="btn" onclick={copy}><Icon name="copy" />{t("code.copy")}</button>
        <p class="hint">{t("code.safariHelp")}</p>
      {/if}
      <ol><li>{t("code.step1")}</li><li>{t("code.step2")}</li><li>{t("code.step3")}</li></ol>
      <p class="hint">{t("code.check")}: <b class="mono">{code.check}</b></p>
      <p class="hint" role="status">{t("code.wait")}</p>
      <button class="btn" onclick={stop}>{t("code.cancel")}</button>
    {/if}
  </div>
{:else}
  {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
  {#if (app || lite) && google && !self}<button class="provider google" disabled={busy} onclick={() => start(true)}><BrandMark name="google" /><span>{t("auth.with", { name: "Google" })}</span></button>{/if}
  <button class="btn big" disabled={busy} onclick={() => start()}><Icon name="pc" />{t(error ? "code.again" : "code.start")}</button>
{/if}

<style>
  .code-in { display: grid; gap: 12px; justify-items: center; padding: 18px; border: 1px solid var(--line, rgb(255 255 255 / 14%)); border-radius: 20px; }
  h2 { margin: 0; font-size: 1rem; }
  ol { margin: 0; padding-left: 1.5em; list-style: decimal; display: grid; gap: 6px; text-align: left; line-height: 1.45; }
  .said { display: grid; gap: 10px; justify-items: center; text-align: center; }
  .said p { margin: 0; }
  .said .bignumber { white-space: nowrap; }
  :global(:root.lite) .code-in { border: 0; padding: 0; }
  /* a low window: the code beside the picture, only what is needed */
  @media (max-height: 820px) and (min-width: 560px), (max-height: 640px) and (min-width: 440px) {
    .code-in.qr { grid-template-columns: auto minmax(0, 1fr); column-gap: 20px; align-items: center; --qr: 196px; }
    .qr h2 { grid-column: 1 / -1; }
    .said { gap: 8px; }
    .said .bignumber { font-size: 1.5rem; }
    .said .where { display: none; }
  }
</style>
