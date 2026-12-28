<script lang="ts">
  // "Me": who one is, the favourites, and the way to everything that is set.
  import { app, logout } from "../lib/state.svelte";
  import { api, ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { toast, notifyWanted } from "../lib/ui.svelte";
  import { route } from "../lib/route.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import AvatarSheet from "../lib/AvatarSheet.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import Icon from "../lib/Icon.svelte";
  import Gem from "../lib/Gem.svelte";
  import Secrets from "../lib/eggs/Secrets.svelte";
  import FavouritePicker from "../lib/FavouritePicker.svelte";
  import MeRows from "./MeRows.svelte";
  import { iosApp, isIos } from "../lib/platform";

  let name = $state("");
  let editing = $state(false);
  let picking = $state(false);

  const online = $derived(app.friends.filter((f) => app.online[f.id]).length);
  const stats = $derived([["stat.friends", app.friends.length], ["me.online", online], ["stat.groups", app.groups.length], ["stat.devices", app.devices.length]] as const);

  // back from linking a sign-in (#/profile/linked)
  $effect(() => { if (route.name === "profile" && route.id === "linked") toast(t("account.linked")); });

  function edit() { name = app.user?.displayName ?? ""; editing = true; }
  async function save(e: Event) {
    e.preventDefault();
    try { await api("PATCH", "/api/me", { displayName: name }); app.user!.displayName = name.trim(); editing = false; toast(t("common.saved")); }
    catch (err) { toast(errText(err instanceof ApiError ? err.code : "generic")); }
  }
</script>

<h1 class="page-title">{t("profile.title")}</h1>

<div class="me-grid">
  <div class="me-col">
    <section class="panel identity" aria-label={app.user?.displayName}>
      <span class="id-gem" aria-hidden="true"><Gem size="100%" live /></span>
      <div class="id-row">
        <button type="button" class="pic-button" onclick={() => (picking = true)} aria-label={t("pic.change")}><Avatar name={app.user?.displayName ?? "?"} id={app.user?.id} size={72} /><span class="pic-badge" aria-hidden="true"><Icon name="camera" /></span></button>
        <span class="meta"><b>{app.user?.displayName}</b><span>@{app.user?.username}</span>
          <span class="live"><span class="led" class:on={app.connected || app.demo} aria-hidden="true"></span>{t(app.connected || app.demo ? "conn.online" : "conn.offline")}</span></span>
        <button type="button" class="icon-btn me-edit" onclick={edit} aria-label={t("me.edit")} title={t("me.edit")}><Icon name="pen" /></button>
      </div>
      <dl class="me-stats">{#each stats as [label, n]}<div><dt>{t(label, { n })}</dt><dd>{n}</dd></div>{/each}</dl>
    </section>

    {#if isIos() && !(iosApp() && notifyWanted())}
      <a class="panel flush me-nudge" href="#/settings/notifications"><span class="row-item"><span class="row-ic"><Icon name="bell" /></span><span class="meta"><b>{t("profile.notifyOn")}</b>{#if !iosApp()}<span>{t("me.addToHome")}</span>{/if}</span><span class="chev" aria-hidden="true"><Icon name="back" /></span></span></a>
    {/if}

    <FavouritePicker />
  </div>

  <div class="me-col">
    <MeRows />
    <button class="btn sign-out" onclick={logout} disabled={app.leaving}><Icon name="out" />{t(app.demo ? "demo.exit" : "profile.signOut")}</button>
    <Secrets />
  </div>
</div>

{#if editing}
  <Sheet title={t("me.edit")} onclose={() => (editing = false)}>
    <form class="stack" onsubmit={save}>
      <button type="button" class="btn" onclick={() => { editing = false; picking = true; }}><Icon name="camera" />{t("pic.change")}</button>
      <div class="field"><label for="dn">{t("auth.displayName")}</label><input id="dn" class="input" bind:value={name} maxlength="40" /></div>
      <button class="btn primary" disabled={!name.trim() || name.trim() === app.user?.displayName}>{t("profile.save")}</button>
    </form>
  </Sheet>
{/if}
{#if picking}<AvatarSheet onclose={() => (picking = false)} />{/if}
