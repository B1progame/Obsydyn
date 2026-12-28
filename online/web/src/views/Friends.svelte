<script lang="ts">
  import { app, requestFriend, respondFriend } from "../lib/state.svelte";
  import { ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { ui, toast } from "../lib/ui.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Empty from "../lib/Empty.svelte";
  import Skeleton from "../lib/Skeleton.svelte";
  import ChatSwitch from "./ChatSwitch.svelte";

  let q = $state("");
  let name = $state("");
  let error = $state("");
  let busy = $state(false);

  const list = $derived(app.friends
    .filter((f) => (f.displayName + " " + f.username).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(!!app.online[b.id]) - Number(!!app.online[a.id]) || a.displayName.localeCompare(b.displayName)));

  async function wrap(job: () => Promise<unknown>) {
    error = ""; busy = true;
    try { await job(); } catch (e) { error = errText(e instanceof ApiError ? e.code : "generic"); } finally { busy = false; }
  }
  const add = (e: Event) => {
    e.preventDefault();
    wrap(async () => {
      const r: any = await requestFriend(name.trim().toLowerCase());
      toast(t(r.status === "accepted" ? "friends.accepted" : "friends.requested"));
      name = "";
    });
  };
  const respond = (id: string, ok: boolean) => wrap(async () => { await respondFriend(id, ok); if (ok) toast(t("friends.accepted")); });
</script>

<ChatSwitch on="friends"><h1 class="sr">{t("friends.title")}</h1></ChatSwitch>

<div class="columns">
  <div class="col">
    {#if app.incoming.length}
      <section class="panel requests">
        <h2>{t("friends.requests")}</h2>
        {#each app.incoming as p (p.id)}
          <div class="row-item">
            <Avatar name={p.displayName} id={p.id} />
            <span class="meta"><b>{p.displayName}</b><span>@{p.username}</span></span>
          </div>
          <div class="pair"><button class="btn primary small" disabled={busy} onclick={() => respond(p.id, true)}>{t("friends.accept")}</button><button class="btn small" disabled={busy} onclick={() => respond(p.id, false)}>{t("friends.decline")}</button></div>
        {/each}
      </section>
    {/if}

    <label class="search"><Icon name="search" /><input type="search" bind:value={q} placeholder={t("friends.search")} aria-label={t("friends.search")} /></label>
    {#if app.loading}<Skeleton rows={5} />
    {:else}
      <section class="panel flush" aria-label={t("friends.title")}>
        {#each list as f (f.id)}
          <div class="row-item">
            <button class="row-main" onclick={() => (ui.profile = f.id)}>
              <Avatar name={f.displayName} id={f.id} size={48} online={app.online[f.id]} />
              <span class="meta"><b>{f.displayName}</b><span>{t(app.online[f.id] ? "friends.online" : "friends.offline")}</span></span>
            </button>
            <a class="icon-btn" href={"#/chats/" + f.id} aria-label={t("friends.message") + ": " + f.displayName}><Icon name="chat" /></a>
          </div>
        {:else}
          <Empty icon="users" text={q ? t("friends.noMatch", { q }) : t("friends.none")} />
        {/each}
      </section>
    {/if}
  </div>

  <div class="col">
    <form class="panel" onsubmit={add}>
      <h2>{t("friends.add")}</h2>
      <input class="input" bind:value={name} placeholder={t("friends.addPlaceholder")} aria-label={t("friends.addPlaceholder")} autocapitalize="none" spellcheck="false" maxlength="24" />
      <button class="btn primary" disabled={busy || name.trim().length < 3}>{t("friends.send")}</button>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
    </form>

    {#if app.outgoing.length}
      <section class="panel">
        <h2>{t("friends.sent")}</h2>
        {#each app.outgoing as p (p.id)}<div class="row-item compact"><Avatar name={p.displayName} id={p.id} size={32} /><span class="meta"><b>{p.displayName}</b></span></div>{/each}
      </section>
    {/if}
  </div>
</div>
