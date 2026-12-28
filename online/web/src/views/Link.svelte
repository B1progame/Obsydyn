<script lang="ts">
  // Confirms the short code the Obsydyn app on a PC shows.
  import { untrack } from "svelte";
  import { api, ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { route } from "../lib/route.svelte";
  import { app, refreshDevices } from "../lib/state.svelte";
  import { offerTo } from "../lib/history.svelte";
  import { shortCheck } from "../lib/crypto";
  import { know } from "../lib/trustui.svelte";
  import Icon from "../lib/Icon.svelte";
  import QrScan from "../lib/QrScan.svelte";
  import { loadPicture, picture, watchJoin, type LinkState } from "../lib/pclink/state";

  // #/link/scan opens the camera, #/link/<code> asks about that code
  const scanning = $derived(route.id === "scan");
  let code = $state("");
  let found = $state<{ label: string; pub: string } | null>(null);
  let done = $state<"" | "yes" | "no">("");
  let error = $state(""), full = $state(false);
  // the picture of the two devices: each step is what really happened
  let Pic = $state.raw(picture.it);
  let looking = $state(false), joined = $state(false), late = $state(false);
  const phase = $derived<LinkState | null>(
    done === "no" ? "refused" : done === "yes" ? (joined ? "joined" : late ? "timeout" : "waiting") : found ? "asking" : looking ? "searching" : null);
  const other = $derived(/iphone|ipad|android/i.test(found?.label ?? "") ? "phone" : "pc");
  $effect(() => { if (route.id) loadPicture().then((c) => (Pic = c)); });
  $effect(() => {
    joined = late = false;
    if (done !== "yes" || !found) return;
    return watchJoin(found.pub, { look: async () => (await api("GET", "/api/me")).devices ?? [], joined: () => (joined = true), late: () => (late = true) });
  });
  async function run(job: () => Promise<void>) {
    error = ""; full = false;
    try { await job(); } catch (e) { full = e instanceof ApiError && e.code === "too_many_devices"; error = errText(e instanceof ApiError ? e.code : "generic"); }
  }
  const look = (e?: Event) => { e?.preventDefault(); run(async () => { looking = true; try { found = await api("GET", "/api/devices/link/" + encodeURIComponent(code.trim())); } finally { looking = false; } }); };
  const answer = (approve: boolean) => run(async () => { const had = !!found && app.devices.some((d) => d.pub === found!.pub && d.approved !== 0); await api("POST", "/api/devices/link", { code, approve }); if (approve && found) know(found.pub); done = approve ? "yes" : "no"; await refreshDevices(); if (approve && !had) give(); });
  // one tap gives a new browser the history too (Lite is this page too; the PC app asks for it itself)
  const give = () => { const d = found && /^(Web-App|Safari|Chrome|Edge|Firefox|Browser|Obsydyn Lite) · /.test(found.label) && app.devices.find((x) => x.pub === found!.pub); if (d) void offerTo(d.id).catch(() => {}); };
  // nothing is signed in here: a code, typed or scanned, only leads to the question below
  $effect(() => {
    const id = route.id;
    untrack(() => { if (id === "scan") return; code = id.toUpperCase(); found = null; done = ""; error = ""; if (id) look(); });
  });
  // the scan page is replaced, so Back does not open the camera again
  const scanned = (c: string) => location.replace("#/link/" + c);
  const leave = () => history.back();
</script>

{#if scanning}<QrScan onfound={scanned} onclose={leave} />{/if}
<h1 class="page-title">{t("link.title")}</h1>
<section class="panel narrow">
  {#if Pic && phase}<Pic {phase} {other} />{/if}
  {#if done}
    {#if !Pic || joined}<p class="big-line" role="status">{t(done === "yes" ? "link.done" : "link.denied")}</p>{/if}
    {#if joined && other === "pc"}<a class="btn" href="#/pc"><Icon name="pc" />{t("pc.title")}</a>{/if}
    <a class="btn primary" href="#/home">{t("nav.home")}</a>
  {:else if found}
    <p>{t("link.ask", { name: found.label })}</p>
    <p class="bignumber mono">{shortCheck(found.pub)}</p>
    <p class="quiet">{t("link.warn")}</p>
    <p class="quiet">{t("trust.older")}</p>
    <div class="pair"><button class="btn primary" onclick={() => answer(true)}><Icon name="check" />{t("link.yes")}</button><button class="btn" onclick={() => answer(false)}>{t("link.no")}</button></div>
  {:else}
    <p class="quiet">{t("link.help")}</p>
    <form class="stack" onsubmit={look}>
      <div class="field"><label for="lc">{t("link.code")}</label><input id="lc" class="input mono" bind:value={code} maxlength="9" autocapitalize="characters" spellcheck="false" /></div>
      <button class="btn primary" disabled={code.replace(/[^A-Za-z0-9]/g, "").length !== 8}>{t("auth.next")}</button>
    </form>
    <a class="btn" href="#/link/scan"><Icon name="scan" />{t("qr.open")}</a>
  {/if}
  {#if error}<p class="err" role="alert">{error}</p>{#if full}<a class="btn" href="#/settings/devices">{t("profile.devices")}</a>{/if}{/if}
</section>
