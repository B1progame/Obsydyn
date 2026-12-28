<script lang="ts">
  import { untrack } from "svelte";
  import { unlockSound } from "./lib/ring";
  import { startKeyboard } from "./lib/keyboard";
  import { stuck, unstick } from "./lib/Sound.svelte";
  import LiveBar from "./lib/LiveBar.svelte";
  import LiveMedia from "./lib/LiveMedia.svelte";
  import CallControls from "./lib/CallControls.svelte";
  import { fade, fly } from "svelte/transition";
  import { app, boot } from "./lib/state.svelte";
  import { goBack, goHash, hashNow, replaceHash, route } from "./lib/route.svelte";
  import { t, i18n } from "./lib/i18n.svelte";
  import { ui, dismiss, calm } from "./lib/ui.svelte";
  import { call } from "./lib/call.svelte";
  import { ring } from "./lib/ring";
  import { party, loadParties } from "./lib/party.svelte";
  import { loadChildren } from "./lib/parents.svelte";
  import Icon from "./lib/Icon.svelte";
  import Brand from "./lib/Brand.svelte";
  import Auth from "./views/Auth.svelte";
  import Finish from "./views/Finish.svelte";
  import Gate from "./views/Gate.svelte";
  import Link from "./views/Link.svelte";
  import Connection from "./lib/Connection.svelte";
  import { easter, keys, longPress } from "./lib/easter.svelte";
  import { hud } from "./lib/ui.svelte";
  import Backdrop from "./lib/Backdrop.svelte";
  import Landing from "./views/Landing.svelte";
  import Home from "./views/Home.svelte";
  import Friends from "./views/Friends.svelte";
  import Chats from "./views/Chats.svelte";
  import Party from "./views/Party.svelte";
  import Family from "./views/Family.svelte";
  import Profile from "./views/Profile.svelte";
  import Settings from "./views/Settings.svelte";
  import IosInstall from "./lib/IosInstall.svelte";
  import { needsInstall, inLite } from "./lib/platform";
  import { LITE_DESK } from "./lite/flag";
  import MyPc from "./views/MyPc.svelte";
  import Games from "./views/Games.svelte";
  import Quests from "./views/Quests.svelte";
  import { loadExtras } from "./lib/extras.svelte";
  import Admin from "./views/Admin.svelte";
  import CallOverlay from "./views/CallOverlay.svelte";
  import Banners from "./lib/Banners.svelte";
  import CallEnd from "./lib/CallEnd.svelte";
  import FriendSheet from "./views/FriendSheet.svelte";
  import SafetySheet from "./views/SafetySheet.svelte";
  import HoldSheet from "./lib/HoldSheet.svelte";
  import DevicePrompt from "./lib/DevicePrompt.svelte";
  import HistoryPrompt from "./lib/HistoryPrompt.svelte";
  import HistoryCard from "./lib/HistoryCard.svelte";
  import { dockBar } from "./lib/dock/dock";
  import { startEggs, quietPage } from "./lib/eggs/start";
  import { manage, watchManage, END_AFTER, wasLocked, INFO_VERSION } from "./lib/manage.svelte";
  import Locked from "./views/Locked.svelte";
  import Info from "./views/Info.svelte";
  import ReportSheet from "./views/ReportSheet.svelte";
  import ManageAsk from "./views/ManageAsk.svelte";
  import { discover } from "./lib/eggs/found.svelte";
  import EggFilm from "./lib/eggs2/EggFilm.svelte";
  import { playFilm, setFilmGuard, stopFilm } from "./lib/eggs2/play.svelte";
  import { startGestures } from "./lib/eggs2/gestures";
  import { stopLive } from "./lib/eggs2/live";
  import { shatterPage } from "./lib/eggs2/shatter";

  let { demo = false }: { demo?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  boot(demo);

  const tabs = [
    { id: "home", icon: "home" }, { id: "chats", icon: "chat" }, { id: "party", icon: "party" },
    { id: "games", icon: "games" }, { id: "profile", icon: "profile" },
  ];
  // pages that live inside a tab: which one stays lit for each
  const inTab: Record<string, string> = {
    friends: "chats", link: "profile", settings: "profile", admin: "profile", family: "profile",
    pc: "games", quests: "games", wrapped: "games",
  };
  // the pages behind the rows of "Me"; a bare or unknown #/settings lands on "Me" itself
  const subPages = ["appearance", "notifications", "calls", "devices", "privacy", "storage", "about"];
  // the game lies over whatever page it was opened from, which stays as it was
  let under = $state("home");
  $effect(() => { if (route.name !== "play") under = route.name; });
  // Here and not in the call screen: that one fades out before it goes, and in a hidden tab a fade never ends,
  // so the ringing went on for good.
  $effect(() => { if (call.phase === "in" || call.phase === "out") return ring(call.phase); });
  const loadPlay = () => import("./views/Flow.svelte");
  const loadOrbit = () => import("./views/Orbit.svelte");
  const loadPendel = () => import("./views/Pendel.svelte");
  const loadJet = () => import("./views/Jet.svelte");
  const loadWrapped = () => import("./views/Wrapped.svelte");
  // leaving a game leads back to where one came from, as the browser's Back would; a game that was
  // opened by its address alone leads to the games
  let cameIn = false, before: string | null = null;
  $effect.pre(() => { const now = route.name; if (now === "play") cameIn ||= before !== null && before !== "play"; else cameIn = false; before = now; });
  const leaveGame = () => (cameIn ? goBack() : replaceHash("#/games"));
  // there is no page of its own for choosing any more: an old #/play lands on the games
  $effect(() => { if (app.ready && route.name === "play" && !route.id) replaceHash(open ? "#/games" : "#/home"); });
  $effect(() => startEggs(() => !!app.user && (open || app.status === "waiting")));
  const pulled = () => { if (!quietPage()) discover("lens"); };
  const page = $derived(route.name === "play" ? under : route.name);
  const wanted = $derived(page === "admin" && !app.user?.isAdmin || page === "settings" && !subPages.includes(route.id) ? "profile" : page);
  const view = $derived(tabs.some((x) => x.id === wanted) || wanted in inTab ? wanted : "home");
  const at = $derived(view === "settings" ? "settings/" + route.id : view);
  $effect(() => { if (open && app.user && route.name === "admin" && !app.user.isAdmin) location.replace("#/profile"); });
  const open = $derived(app.status === "approved" && app.approved);
  // the app's link page, and a party handed over from the iPhone app, are remembered across the sign-in
  $effect(() => { if (app.ready && !app.user && (route.name === "link" || (route.name === "party" && route.id))) { sessionStorage.setItem("after", hashNow()); goHash("#/signin"); } });
  const tabId = $derived(inTab[view] ?? view);
  const index = $derived(tabs.findIndex((x) => x.id === tabId));
  const badges = $derived<Record<string, number>>({
    chats: Object.values(app.unread).reduce((a, b) => a + b, 0) + app.incoming.length,
    party: party.rooms.filter((r) => r.id !== party.id).length,
    profile: app.requests.length + app.devices.filter((d) => d.approved === 0).length,
  });
  const ms = calm() ? 0 : 240;
  const live = $derived(!!app.user && open && ((call.mini && call.phase !== "idle") || (!!party.id && view !== "party")));
  // pages make room for the bar above the dock
  $effect(() => { document.documentElement.classList.toggle("has-live", live); });

  // parents' lock, the info page: asked from the server once the account and this device are in
  $effect(() => { if (app.ready && app.user && open) return untrack(() => watchManage()); });
  const locked = $derived((manage.st ? manage.st.locked : !app.demo && wasLocked()) || (app.demo && manage.preview));
  // a running call gets its short notice before the locked page takes over
  const busyCall = $derived(call.phase !== "idle" || !!party.id);
  // a run is on in one of the games: a lock lets it finish its short notice, everything else is shut at once
  let gameRun = $state(false);
  const playing = $derived(route.name === "play" && !!route.id && !!app.user && (!locked || gameRun));
  $effect(() => { if (!locked || !gameRun) return; const end = setTimeout(() => (gameRun = false), END_AFTER); return () => clearTimeout(end); });
  $effect(() => { if (open && !app.demo && manage.st && manage.st.infoSeen < INFO_VERSION) manage.info = true; });

  unlockSound();
  $effect(() => { if (app.ready && app.user && open) untrack(() => loadExtras()); });
  // the number on the Home Screen icon
  $effect(() => {
    const n = Object.values(app.unread).reduce((a, b) => a + b, 0);
    (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {});
  });
  // the screen of a phone must not go dark in the middle of a call
  $effect(() => {
    if (call.phase === "idle" && !party.id) return;
    let lock: WakeLockSentinel | undefined, over = false;
    const hold = () => { if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => { if (over) l.release(); else lock = l; }).catch(() => {}); };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => { over = true; document.removeEventListener("visibilitychange", hold); lock?.release(); };
  });

  // the egg films: never on a quiet page, in a call or party, or with an account locked by parents
  const filmBlocked = () => !app.user || !open || quietPage() || busyCall || !!call.mini || locked || !!document.querySelector("dialog.story, dialog[open]");
  setFilmGuard(filmBlocked);
  // a call that rings takes the screen at once
  $effect(() => { if (busyCall || locked) untrack(() => { stopFilm(); stopLive(); }); });
  $effect(() => startGestures(() => !filmBlocked() && route.name !== "play", (film, at) =>
    playFilm(film, "", film === "shatter" && !calm() ? () => shatterPage(document.getElementById("app")!, at.x, at.y) : undefined)));

  // the on-screen keyboard of a phone (lib/keyboard.ts)
  $effect(() => startKeyboard());

  let loaded = "";
  $effect(() => {
    const id = app.user?.id ?? "";
    if (!id) loaded = "";
    if (!id || !open || id === loaded) return;
    loaded = id;
    loadParties().catch(() => {});
    loadChildren().catch(() => {});
  });

  /** another page starts at its top, not where the last one was left */
  function pageTop(box: HTMLElement, _: string) {
    return { update: () => { box.scrollTop = 0; scrollTo(0, 0); } };
  }
</script>

<svelte:window onkeydown={(e) => { if (!quietPage() && route.name !== "play") keys(e); }} />
<Backdrop strong={!app.user || !open} />
{#if easter.burst}<div class="burst" aria-hidden="true">{#each Array(18) as _, i}<i style="--a:{i * 20}deg;--d:{(i % 3) * 60}ms"></i>{/each}</div>{/if}

{#if !app.ready}
  <div class="splash" role="status" aria-label={t("common.loading")}><Brand /></div>
{:else if route.name === "finish" || route.name === "email"}
  <Finish />
{:else if !app.user}
  {#if route.name === "register"}<Auth mode="register" />
  {:else if route.name === "signin" || inLite()}<Auth mode="signin" />
  {:else}<Landing />{/if}
{:else if !open}
  <Gate />
{:else if locked && !busyCall}
  <Locked />
  {#if manage.info}<Info />{/if}
  {#if manage.report}<ReportSheet />{/if}
{:else}
  {#if locked}<div class="lock-soon" role="alert">{t("lock.soon")}</div>{/if}
  <a class="skip" href="#main" onclick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>{t("nav.skip")}</a>
  <div class="page" use:pageTop={at}>
  <header class="top">
    <a class="top-brand" href="#/home" use:longPress draggable="false"><Brand /></a>
    <div class="top-right">
      {#if hud.on}<Connection compact />{/if}
      {#if !app.connected && !app.loading}<span class="conn" role="status">{t("conn.offline")}</span>{/if}
      {#if app.demo}
        <span class="demo-badge">{t("demo.badge")}</span>
        <span class="demo-note">{t("demo.note")}</span>
        <a class="btn small" href="/" onclick={() => sessionStorage.setItem("demo-left", "1")}>{t("demo.exit")}</a>
      {/if}
    </div>
  </header>

  <main id="main" tabindex="-1" inert={playing}>
    {#key at}
      <div class="view">
        {#if view === "home" && needsInstall() && !app.demo}<IosInstall dismissible />{/if}
        {#if (view === "home" || (view === "chats" && !route.id)) && !app.demo}<HistoryCard />{/if}
        {#if view === "home"}<Home />
        {:else if view === "link"}<Link />
        {:else if view === "friends"}<Friends />
        {:else if view === "chats"}<Chats />
        {:else if view === "party"}<Party />
        {:else if view === "family"}<Family />
        {:else if view === "settings"}<Settings />
        {:else if view === "games"}<Games />
        {:else if view === "pc"}<MyPc />
        {:else if view === "quests"}<Quests />
        {:else if view === "wrapped"}{#await loadWrapped() then w}<w.default />{/await}
        {:else if view === "admin"}<Admin />
        {:else}<Profile />{/if}
      </div>
    {/key}
  </main>
  </div>

  <nav class="dock" aria-label={t("nav.main")} class:in-thread={view === "chats" && route.id} inert={playing} use:dockBar={{ farPull: pulled }}>
    <span class="dock-lens" style="--i:{Math.max(index, 0)}" class:none={index < 0} aria-hidden="true"></span>
    {#each tabs as tab (tab.id)}
      <a href={"#/" + tab.id} class:on={tabId === tab.id} aria-current={view === tab.id ? "page" : undefined}>
        <span class="dock-ic"><Icon name={tab.icon} />{#if badges[tab.id]}<span class="count">{badges[tab.id]}</span>{/if}</span>
        <span class="dock-label">{t("nav." + tab.id)}</span>
      </a>
    {/each}
  </nav>

  {#if party.id}<LiveMedia />{/if}
  {#if call.phase !== "idle" || party.id}<CallControls />{/if}
  {#if live}<LiveBar />{/if}
  {#if ui.profile}<FriendSheet />{/if}
  {#if ui.safety}<SafetySheet />{/if}
  <HoldSheet />
  {#if call.phase !== "idle"}<CallOverlay />{/if}
  {#if !locked}<Banners />{/if}
  <CallEnd />
  <DevicePrompt />
  {#if !locked}<HistoryPrompt />{/if}
  {#if manage.info}<Info />{/if}
  {#if manage.report}<ReportSheet />{/if}
  <ManageAsk />
{/if}

<!-- Obsydyn Lite has its own desktop layout around the views; signed out ("bare") only the controller -->
{#if LITE_DESK && inLite() && app.ready}{#await import("./lite/Shell.svelte") then s}<s.default {view} {badges} bare={!app.user || !open || locked} />{/await}{/if}

{#if playing && locked && !busyCall}<div class="lock-soon game" role="alert">{t("lock.soonGame")}</div>{/if}
{#if playing}
  {#if route.id === "flow"}
    {#await loadPlay() then game}
      <game.default friends={open ? app.friends : []} lang={i18n.lang} paused={call.phase === "in" || (call.phase !== "idle" && !call.mini)} onexit={leaveGame} onrun={(on) => (gameRun = on)} />
    {/await}
  {:else if route.id.startsWith("orbit")}
    <!-- "orbit-123" is a friend's course -->
    {#key route.id}
      {#await loadOrbit() then game}
        <game.default friends={open ? app.friends : []} seed={Number(route.id.slice(6)) || undefined} quiet={call.phase !== "idle" || !!party.id} paused={call.phase === "in" || (call.phase !== "idle" && !call.mini)} onexit={leaveGame} onrun={(on) => (gameRun = on)} />
      {/await}
    {/key}
  {:else if route.id.startsWith("jet")}
    <!-- "jet-123" is a friend's course and time -->
    {#key route.id}
      {#await loadJet() then game}
        <game.default friends={open ? app.friends : []} seed={Number(route.id.slice(4)) || undefined} quiet={call.phase !== "idle" || !!party.id} paused={call.phase === "in" || (call.phase !== "idle" && !call.mini)} onexit={leaveGame} onrun={(on) => (gameRun = on)} />
      {/await}
    {/key}
  {:else if route.id.startsWith("pendel")}
    <!-- "pendel-123" is a friend's course -->
    {#key route.id}
      {#await loadPendel() then game}
        <game.default friends={open ? app.friends : []} seed={Number(route.id.slice(7)) || undefined} quiet={call.phase !== "idle" || !!party.id} paused={call.phase === "in" || (call.phase !== "idle" && !call.mini)} onexit={leaveGame} onrun={(on) => (gameRun = on)} />
      {/await}
    {/key}
  {/if}
{/if}

<EggFilm blocked={filmBlocked} skipLabel={t("egg.skip")} />

<div class="toasts" role="status" aria-live="polite">
  {#if stuck.list.length}<button class="btn primary" onclick={unstick}>{t("call.soundOn")}</button>{/if}
  {#if call.notice}<div class="toast" transition:fade={{ duration: ms }}>{t(call.notice)}</div>{/if}
  {#each ui.toasts as x (x.id)}
    <div class="toast" transition:fly={{ y: -12, duration: ms }}>
      <span>{x.text}</span>
      {#if x.href}<a href={x.href} onclick={() => dismiss(x.id)}>{t("toast.open")}</a>{/if}
    </div>
  {/each}
</div>
