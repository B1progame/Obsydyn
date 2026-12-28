<script lang="ts">
  import { segDrag } from "../lib/segdrag";
  // One short page for each row of "Me" (#/settings/<page>). Wide screens keep the rows beside it.
  import { know } from "../lib/trustui.svelte";
  import { ringOn, setRing } from "../lib/ring";
  import { onMount, type Component } from "svelte";
  import { app, logout, refreshDevices, myKey, typingPref } from "../lib/state.svelte";
  import { api, ApiError } from "../lib/api";
  import { t, when, errText, i18n, setLang, LANGS, NAMES } from "../lib/i18n.svelte";
  import { shortCheck, b64url } from "../lib/crypto";
  import { toast, hud, setHud } from "../lib/ui.svelte";
  import { route, goHash } from "../lib/route.svelte";
  import Icon from "../lib/Icon.svelte";
  import Notify from "../lib/Notify.svelte";
  import VersionCard from "../lib/VersionCard.svelte";
  import Account from "./Account.svelte";
  import AccountCare from "./AccountCare.svelte";
  import MeRows from "./MeRows.svelte";
  import MediaStorage from "../lib/media/MediaStorage.svelte";
  import { ask as askHistory, offerTo, myAsk } from "../lib/history.svelte";
  import { mediaStore, clearMedia } from "../lib/media/media.svelte";
  import Connection from "../lib/Connection.svelte";
  import MicLog from "../lib/MicLog.svelte";
  import SafariMove from "../lib/SafariMove.svelte";
  import VoiceSettings from "../lib/voice/VoiceSettings.svelte";
  import { keep, setKeep } from "../lib/mic.svelte";
  import { iosApp } from "../lib/platform";
  import { extras, setBlock } from "../lib/extras.svelte";
  import { easter, setAccent as apply } from "../lib/easter.svelte";

  // the noise removal brings its own switch; it shows here once it is there
  const noise = Object.values(import.meta.glob<{ default: Component }>("../lib/noise/NoiseSwitch.svelte", { eager: true }))[0]?.default;

  const TITLES: Record<string, string> = { appearance: "profile.appearance", notifications: "profile.notify", calls: "me.calls", devices: "me.devices", privacy: "me.privacy", storage: "me.storage", about: "me.about" };
  const sub = $derived(route.id);

  const accents = $derived(["obsidian", "violet", "glacier", "jade", "amber", "coral", "rose", ...(easter.prism ? ["prism"] : [])]);
  let accent = $state(localStorage.getItem("accent") ?? "obsidian");
  $effect(() => { if (easter.prism) accent = localStorage.getItem("accent") ?? accent; });
  function setAccent(k: string) { accent = k; apply(k); }

  let ringtone = $state(ringOn());
  let error = $state("");
  onMount(() => { refreshDevices().catch(() => {}); });
  const wrap = async (f: () => Promise<void>) => { error = ""; try { await f(); } catch (e) { error = errText(e instanceof ApiError ? e.code : "generic"); toast(error); } };

  const approve = (id: string) => wrap(async () => { await api("POST", "/api/devices/approve", { id }); const pub = app.devices.find((d) => d.id === id)?.pub; if (pub) know(pub); await refreshDevices(); void offerTo(id).catch(() => {}); });
  const give = (id: string) => wrap(async () => { if (!(await offerTo(id))) toast(t("hist.none")); });
  const get = () => wrap(async () => { await askHistory(); goHash("#/home"); });
  const otherDevices = $derived(app.devices.filter((d) => d.id !== app.deviceId && d.approved !== 0));
  const revoke = (id: string) => wrap(async () => { await api("DELETE", "/api/devices/" + id); await refreshDevices(); });
  const del = () => wrap(async () => { if (!confirm(t("profile.deleteConfirm"))) return; await api("DELETE", "/api/me"); await logout(); });
</script>

<div class="sub-grid">
  <div class="sub-aside"><MeRows active={sub} /></div>
  <div class="stack sub-page">
    <a class="btn small back" href="#/profile"><Icon name="back" />{t("nav.profile")}</a>
    <h1 class="page-title sub-title">{t(TITLES[sub] ?? "settings.title")}</h1>
    {#if error}<p class="err" role="alert">{error}</p>{/if}

    {#if sub === "appearance"}
      <section class="panel">
        <p class="label">{t("profile.accent")}</p>
        <div class="swatches" role="group" aria-label={t("profile.accent")}>{#each accents as k}<button class="swatch" data-accent={k} class:on={accent === k} aria-pressed={accent === k} aria-label={k} onclick={() => setAccent(k)}></button>{/each}</div>
        <p class="label">{t("profile.language")}</p>
        <div class="langs" role="group" aria-label={t("profile.language")}>{#each LANGS as l}<button lang={l} class:on={i18n.lang === l} aria-pressed={i18n.lang === l} onclick={() => setLang(l)}>{NAMES[l]}</button>{/each}</div>
      </section>
      <section class="panel look" aria-label={t("me.preview")}>
        <p class="label">{t("me.preview")}</p>
        <div class="look-chat" aria-hidden="true">
          <p class="bubble">{t("demo.reply1")}</p>
          <p class="bubble mine">{t("demo.reply2")}</p>
        </div>
        <div class="look-row" aria-hidden="true">
          <span class="btn primary">{t("party.start")}</span>
          <span class="look-switch"></span>
          <span class="count">2</span>
        </div>
      </section>
    {:else if sub === "notifications"}
      <Notify />
    {:else if sub === "calls"}
      {#if noise}{@const Noise = noise}<Noise />{/if}
      <VoiceSettings />
      <section class="panel">
        <label class="toggle"><span>{t("settings.ringtone")}</span><input type="checkbox" role="switch" checked={ringtone} onchange={(e) => { ringtone = e.currentTarget.checked; setRing(ringtone); }} /></label>
        {#if iosApp()}<label class="toggle"><span>{t("mic.keep")}<small class="hint">{t("mic.keepHint")}</small></span><input type="checkbox" role="switch" checked={keep.on} onchange={(e) => setKeep(e.currentTarget.checked)} /></label>{/if}
        <SafariMove />
        <MicLog />
      </section>
      <section class="panel">
        <h2>{t("conn.title")}</h2>
        <Connection />
        <label class="toggle"><span>{t("conn.hud")}</span><input type="checkbox" role="switch" checked={hud.on} onchange={(e) => setHud(e.currentTarget.checked)} /></label>
      </section>
    {:else if sub === "devices"}
      <a class="btn primary big" href="#/link/scan"><Icon name="scan" />{t("qr.pc")}</a>
      <section class="panel">
        <h2>{t("profile.devices")}</h2>
        <p class="quiet">{t("profile.deviceHelp")}</p>
        {#each app.devices as d (d.id)}
          <div class="row-item compact"><span class="row-ic"><Icon name="key" /></span><span class="meta"><b>{d.label}</b><span class="mono">{shortCheck(d.pub)}</span>{#if d.last_seen && d.id !== app.deviceId}<span>{t("profile.lastSeen", { when: when(d.last_seen) })}</span>{/if}</span>
            {#if d.id === app.deviceId}<span class="tag">{t("profile.thisDevice")}</span>{:else}{#if d.approved === 0}<button class="btn small primary" onclick={() => approve(d.id)}>{t("profile.approve")}</button>{/if}<button class="btn small danger" onclick={() => revoke(d.id)}>{t("profile.revoke")}</button>{/if}</div>
        {/each}
        <p class="quiet">{t("profile.key")}: <span class="mono">{shortCheck(b64url(myKey().pub))}</span></p>
      </section>
      {#if !app.demo}
        <section class="panel history-care">
          <h2>{t("hist.title")}</h2>
          <p class="quiet">{t("hist.iconGone")}</p>
          {#if otherDevices.length}
            <button class="btn primary" onclick={get}>{t(myAsk() ? "hist.waiting" : "hist.get")}</button>
            {#each otherDevices as d (d.id)}<button class="btn" onclick={() => give(d.id)}><Icon name="send" />{t("hist.sendTo", { device: d.label })}</button>{/each}
            <p class="quiet">{t("hist.reach", { days: app.retentionDays })}</p>
          {:else}
            <p class="quiet">{t("hist.alone")}</p>
          {/if}
        </section>
      {/if}
      <Account />
    {:else if sub === "privacy"}
      <section class="panel">
        <label class="toggle"><span>{t("chat.typingSetting")}</span><input type="checkbox" role="switch" checked={typingPref.get()} onchange={(e) => typingPref.set(e.currentTarget.checked)} /></label>
      </section>
      <section class="panel">
        <h2>{t("block.list")}</h2>
        {#each extras.blocked as p (p.id)}
          <div class="row-item compact"><span class="row-ic"><Icon name="ban" /></span><span class="meta"><b>{p.displayName}</b><span>@{p.username}</span></span><button class="btn small" onclick={() => wrap(() => setBlock(p.id, false))}>{t("block.undo")}</button></div>
        {:else}<p class="quiet">{t("me.noneBlocked")}</p>{/each}
      </section>
      <AccountCare />
      <section class="panel">
        <h2>{t("profile.privacy")}</h2>
        <p class="quiet">{t("profile.privacyText")}</p>
        <p class="quiet">{t("chat.retention", { days: app.retentionDays })}</p>
        {#if !app.demo}<button class="btn danger" onclick={del}>{t("profile.delete")}</button>{/if}
      </section>
    {:else if sub === "storage"}
      <MediaStorage used={() => mediaStore.used(app.user!.id)} onclear={clearMedia} onkeep={(days) => void mediaStore.tidy(app.user!.id, days)} />
    {:else if sub === "about"}
      <VersionCard />
    {/if}
  </div>
</div>
