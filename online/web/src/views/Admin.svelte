<script lang="ts">
  import { onMount } from "svelte";
  import { app, loadRequests } from "../lib/state.svelte";
  import { api, ApiError } from "../lib/api";
  import { t, errText, when } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Invites from "../lib/Invites.svelte";
  import CostsCard from "../lib/CostsCard.svelte";
  import OwnerCare from "./OwnerCare.svelte";

  let users = $state<any[]>([]);
  let invites = $state<any[]>([]);

  async function load() {
    const r = await api("GET", "/api/admin");
    users = r.users; invites = r.invites; app.requests = r.requests ?? [];
  }
  onMount(() => { load().catch(() => {}); });
  const wrap = async (f: () => Promise<unknown>) => { try { await f(); await load(); } catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); } };
  const decide = (id: string, action: string) => wrap(async () => { await api("POST", "/api/admin/requests/" + id, { action }); await loadRequests(); });
  const remove = (u: any) => { if (confirm(t("admin.removeConfirm", { name: u.displayName }))) wrap(() => api("DELETE", "/api/admin/users/" + u.id)); };
  const block = (id: string, blocked: boolean) => wrap(() => api("POST", "/api/admin/block/" + id, { blocked }));
  const how = (via: string) => (({ passkey: "Passkey", "google.com": "Google", "github.com": "GitHub", "microsoft.com": "Microsoft", discord: "Discord", emailLink: t("auth.email") }) as Record<string, string>)[via] ?? via;
</script>

<div class="stack">
<a class="btn small back" href="#/profile"><Icon name="back" />{t("nav.profile")}</a>
<h1 class="page-title">{t("admin.title")}</h1>

<section class="panel">
  <h2>{t("admin.requests")}{#if app.requests.length}<span class="count">{app.requests.length}</span>{/if}</h2>
  {#each app.requests as r (r.id)}
    <div class="request">
      <div class="row-item compact"><Avatar name={r.displayName} id={r.id} size={40} /><span class="meta"><b>{r.displayName}</b><span>@{r.username}, {how(r.via)}{r.domain ? ", @" + r.domain : ""}, {when(r.createdAt)}</span></span></div>
      <div class="pair"><button class="btn small primary" onclick={() => decide(r.id, "accept")}><Icon name="check" />{t("admin.accept")}</button><button class="btn small" onclick={() => decide(r.id, "decline")}>{t("admin.decline")}</button><button class="btn small danger" onclick={() => decide(r.id, "block")}>{t("profile.block")}</button></div>
    </div>
  {:else}<p class="quiet">{t("admin.noRequests")}</p>{/each}
</section>

<section class="panel">
  <h2>{t("admin.members")}</h2>
  {#each users as u (u.id)}
    <div class="row-item compact member"><Avatar name={u.displayName} id={u.id} size={32} /><span class="meta"><b>{u.displayName}</b><span>@{u.username}{u.isAdmin ? ", " + t("profile.owner") : ""}{u.blocked ? ", " + t("profile.blocked") : ""}</span></span>
      {#if !u.isAdmin}<span class="acts"><button class="btn small" onclick={() => block(u.id, !u.blocked)}>{u.blocked ? t("profile.unblock") : t("profile.block")}</button><button class="btn small danger" onclick={() => remove(u)}>{t("admin.remove")}</button></span>{/if}</div>
  {/each}
</section>

<Invites {invites} reload={load} />

<CostsCard />

<OwnerCare />
</div>
