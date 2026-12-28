<script lang="ts">
  // The grouped rows of "Me": each opens its own short page and shows what is set now.
  import { onMount } from "svelte";
  import { app } from "../lib/state.svelte";
  import { t, i18n, NAMES } from "../lib/i18n.svelte";
  import { notifyState, notifyWanted } from "../lib/ui.svelte";
  import { ringOn } from "../lib/ring";
  import { extras } from "../lib/extras.svelte";
  import { parents } from "../lib/parents.svelte";
  import { manage } from "../lib/manage.svelte";
  import { mediaStore } from "../lib/media/media.svelte";
  import { fileSize } from "../lib/media/medialang";
  import { VERSION } from "../lib/version";
  import Icon from "../lib/Icon.svelte";

  /** the page that is open beside the list (wide screens) */
  let { active = "" }: { active?: string } = $props();

  let used = $state("");
  onMount(() => { mediaStore.used(app.user!.id).then((n) => (used = fileSize(n))).catch(() => {}); });
  const pending = $derived(app.devices.filter((d) => d.approved === 0).length);
  const push = $derived(notifyState() === "denied" ? "me.blockedState" : notifyWanted() && notifyState() === "granted" ? "me.on" : "me.off");

  interface Row { id: string; href: string; icon: string; title: string; value: string; count?: number; cls?: string }
  const groups = $derived<Row[][]>([
    [
      { id: "appearance", href: "#/settings/appearance", icon: "palette", title: t("profile.appearance"), value: NAMES[i18n.lang] },
      { id: "notifications", href: "#/settings/notifications", icon: "bell", title: t("profile.notify"), value: t(push) },
      { id: "calls", href: "#/settings/calls", icon: "mic", title: t("me.calls"), value: t(ringOn() ? "me.ringOn" : "me.ringOff") },
    ],
    [
      { id: "devices", href: "#/settings/devices", icon: "key", title: t("me.devices"), value: t("me.deviceN", { n: app.devices.length }), count: pending },
      { id: "privacy", href: "#/settings/privacy", icon: "lock", title: t("me.privacy"), value: manage.st?.managed ? t("me.managed") : extras.blocked.length ? t("me.blocked", { n: extras.blocked.length }) : t("me.noneBlocked") },
      { id: "storage", href: "#/settings/storage", icon: "disk", title: t("me.storage"), value: used },
    ],
    [
      { id: "family", href: "#/family", icon: "family", title: t("nav.family"), value: parents.children.length ? parents.children.map((c) => c.nickname).join(", ") : t("me.noChild") },
      ...(app.user?.isAdmin ? [{ id: "admin", href: "#/admin", icon: "users", title: t("admin.title"), value: app.requests.length ? t("me.waiting", { n: app.requests.length }) : "", count: app.requests.length, cls: "admin-link" }] : []),
    ],
    [{ id: "about", href: "#/settings/about", icon: "info", title: t("me.about"), value: VERSION }],
  ]);
</script>

<nav class="me-rows" aria-label={t("settings.title")}>
  {#each groups as rows}
    <div class="panel flush">
      {#each rows as r (r.id)}
        <a class="row-item me-row {r.cls ?? ''}" class:on={active === r.id} aria-current={active === r.id ? "page" : undefined} href={r.href}>
          <span class="row-ic"><Icon name={r.icon} /></span>
          <span class="meta"><b>{r.title}</b>{#if r.value}<span>{r.value}</span>{/if}</span>
          {#if r.count}<span class="count">{r.count}</span>{/if}
          <span class="chev" aria-hidden="true"><Icon name="back" /></span>
        </a>
      {/each}
    </div>
  {/each}
</nav>
