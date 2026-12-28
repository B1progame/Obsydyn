<script lang="ts">
  // Obsydyn Lite's desktop interface around the site's own views: a slim rail, a list column, the page, at
  // wide sizes the person of the open chat, a docked call and the controller. Loaded only inside Lite.
  import "./lite.css";
  import { app, friendOf } from "../lib/state.svelte";
  import { party, room } from "../lib/party.svelte";
  import { call, startCall } from "../lib/call.svelte";
  import { route, go } from "../lib/route.svelte";
  import { ui } from "../lib/ui.svelte";
  import { t } from "../lib/i18n.svelte";
  import Icon from "../lib/Icon.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import CallDock from "./CallDock.svelte";
  import PadKeys from "./PadKeys.svelte";
  import Hints from "./Hints.svelte";
  import { startPad, type Kind } from "./pad";

  let { view, badges, bare = false }: { view: string; badges: Record<string, number>; bare?: boolean } = $props();

  const main = $derived([
    { id: "home", icon: "home", text: t("nav.home") }, { id: "chats", icon: "chat", text: t("nav.chats") },
    { id: "friends", icon: "users", text: t("desk.friends") }, { id: "party", icon: "party", text: t("nav.party") },
    { id: "games", icon: "games", text: t("nav.games") }, { id: "pc", icon: "pc", text: t("desk.pc") },
    { id: "family", icon: "family", text: t("desk.family") },
    ...(app.user?.isAdmin ? [{ id: "admin", icon: "key", text: t("desk.admin") }] : []),
  ]);
  const foot = $derived([{ id: "profile", icon: "profile", text: t("nav.profile") }, { id: "settings", icon: "gear", text: t("desk.settings") }]);
  const href = (id: string) => (id === "settings" ? "#/settings/appearance" : "#/" + id);

  // the list column: in the party, and on the start page once the window has room for it
  const roomy = matchMedia("(min-width: 1341px)");
  let wide = $state(roomy.matches);
  $effect(() => { const set = () => (wide = roomy.matches); roomy.addEventListener("change", set); return () => roomy.removeEventListener("change", set); });
  const listed = $derived(!bare && (view === "party" || (view === "home" && wide)));
  const people = $derived(app.friends.filter((f) => !f.blocked).sort((a, b) => Number(!!app.online[b.id]) - Number(!!app.online[a.id]) || a.displayName.localeCompare(b.displayName)));
  const talking = $derived(new Set(party.rooms.flatMap((r) => r.members.filter((m) => m.joined).map((m) => m.id))));
  const groups = $derived([{ title: t("friends.online"), list: people.filter((f) => app.online[f.id]) }, { title: t("friends.offline"), list: people.filter((f) => !app.online[f.id]) }].filter((g) => g.list.length));
  const here = $derived(view === "party" && party.id ? (room()?.members ?? []).filter((m) => m.joined) : []);
  const person = $derived(!bare && view === "chats" && route.id ? friendOf(route.id) : undefined);

  let width = $state(Math.min(420, Math.max(200, Number(localStorage.getItem("lite-list")) || 264)));
  function size(w: number) { width = Math.min(420, Math.max(200, w)); localStorage.setItem("lite-list", String(width)); }
  function drag(e: PointerEvent) {
    const from = e.clientX, start = width, el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => size(start + m.clientX - from);
    el.onpointerup = () => (el.onpointermove = null);
  }

  $effect(() => {
    const root = document.documentElement;
    if (bare) return;
    root.classList.add("desk");
    root.classList.toggle("desk-listed", listed);
    root.classList.toggle("desk-person", !!person);
    root.style.setProperty("--desk-list", width + "px");
    return () => root.classList.remove("desk", "desk-listed", "desk-person");
  });

  // our own right-click menu on a person or group
  let menu = $state<{ id: string; x: number; y: number; group: boolean } | null>(null);
  function ask(e: MouseEvent, id: string, group = false) {
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { id, group, x: Math.min(e.clientX || box.left + 40, innerWidth - 210), y: Math.min(e.clientY || box.top + 30, innerHeight - 190) };
  }
  const act = (f: (id: string) => void) => () => { const id = menu!.id; menu = null; f(id); };

  let keys = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);
  let pad = $state<Kind | null>(null);
  const order = $derived([...main, ...foot].map((x) => x.id));
  function shortcut(e: KeyboardEvent) {
    if (e.key === "Escape" && (menu || keys)) { e.preventDefault(); menu = null; closeKeys(); return; }
    const n = e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey ? "1234567".indexOf(e.key) : -1;
    if (n < 0 || bare || view === "play") return;
    e.preventDefault();
    go(href(main[n].id).slice(2));
  }
  const closeKeys = () => { if (!keys) return false; keys.focus(); keys = null; return true; };
  $effect(() => startPad({
    rail: (step) => bare || go(href(order[(Math.max(0, order.indexOf(view)) + step + order.length) % order.length]).slice(2)),
    keys: (target) => (keys = target),
    closeKeys,
    used: (kind) => (pad = kind),
  }));
</script>

<svelte:window onkeydown={shortcut} onpointerdown={(e) => { if (menu && !(e.target as Element).closest(".desk-menu")) menu = null; }} />

{#if !bare}
<nav class="rail" aria-label={t("nav.main")}>
  {#each [main, foot] as group, n (n)}
    <div>
      {#each group as x, i (x.id)}
        <a href={href(x.id)} class:on={view === x.id} aria-current={view === x.id ? "page" : undefined} aria-label={badges[x.id] ? `${x.text} (${badges[x.id]})` : x.text}
          aria-keyshortcuts={n === 0 && i < 7 ? `Control+${i + 1}` : undefined} data-tip={x.text}>
          <Icon name={x.icon} />{#if badges[x.id]}<span class="count" aria-hidden="true">{badges[x.id]}</span>{/if}
        </a>
      {/each}
    </div>
  {/each}
</nav>
{/if}

{#if listed}
  <aside class="desk-list" aria-label={t("desk.friends")}>
    {#if view === "party" && here.length}
      <h2>{t("desk.inParty")}</h2>
      {#each here as m (m.id)}<div class="row"><Avatar name={m.displayName} id={m.id} size={34} /><span><b>{m.displayName}</b></span></div>{/each}
    {/if}
    {#each groups as g (g.title)}
      <h2>{g.title}: {g.list.length}</h2>
      {#each g.list as f (f.id)}
        <button class="row" data-menu onclick={() => go("chats/" + f.id)} oncontextmenu={(e) => ask(e, f.id)}>
          <Avatar name={f.displayName} id={f.id} size={34} online={app.online[f.id]} />
          <span><b>{f.displayName}</b><small>{talking.has(f.id) ? t("desk.talking") : t(app.online[f.id] ? "friends.online" : "friends.offline")}</small></span>
          {#if app.unread[f.id]}<em>{app.unread[f.id]}</em>{/if}
        </button>
      {/each}
    {:else}
      <p class="none">{t("desk.noFriends")}</p>
      <a class="btn small" href="#/friends">{t("desk.addFriend")}</a>
    {/each}
    {#if app.groups.length}
      <h2>{t("desk.groups")}</h2>
      {#each app.groups as g (g.id)}
        <button class="row" data-menu onclick={() => go("chats/" + g.id)} oncontextmenu={(e) => ask(e, g.id, true)}>
          <Avatar name={g.name} id={g.id} size={34} group />
          <span><b>{g.name}</b></span>
          {#if app.unread[g.id]}<em>{app.unread[g.id]}</em>{/if}
        </button>
      {/each}
    {/if}
  </aside>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="split" role="separator" aria-orientation="vertical" aria-label={t("desk.width")} aria-valuenow={width} tabindex="0" onpointerdown={drag}
    onkeydown={(e) => { if (e.key === "ArrowLeft") size(width - 16); if (e.key === "ArrowRight") size(width + 16); }}></div>
{/if}

{#if person}
  <aside class="desk-person-col" aria-label={person.displayName}>
    <Avatar name={person.displayName} id={person.id} size={88} online={app.online[person.id]} />
    <h2>{person.displayName}</h2>
    <p>@{person.username}</p>
    <button class="btn" disabled={call.phase !== "idle"} onclick={() => startCall(person!.id, false)}><Icon name="phone" />{t("desk.call")}</button>
    <button class="btn" disabled={call.phase !== "idle"} onclick={() => startCall(person!.id, true)}><Icon name="cam" />{t("desk.video")}</button>
    <button class="btn" onclick={() => (ui.profile = person!.id)}><Icon name="profile" />{t("desk.profile")}</button>
  </aside>
{/if}

{#if menu}
  {@const m = menu}
  <div class="desk-menu" role="menu" style="left:{m.x}px;top:{m.y}px">
    <button role="menuitem" {@attach (el) => el.focus()} onclick={act((id) => go("chats/" + id))}><Icon name="chat" />{t("desk.message")}</button>
    {#if !m.group}
      <button role="menuitem" disabled={call.phase !== "idle"} onclick={act((id) => startCall(id, false))}><Icon name="phone" />{t("desk.call")}</button>
      <button role="menuitem" disabled={call.phase !== "idle"} onclick={act((id) => startCall(id, true))}><Icon name="cam" />{t("desk.video")}</button>
      <button role="menuitem" onclick={act((id) => (ui.profile = id))}><Icon name="profile" />{t("desk.profile")}</button>
    {/if}
  </div>
{/if}

<!-- one set of controls: the party page has its own -->
{#if !bare && (call.phase !== "idle" || (party.id && view !== "party"))}<CallDock />{/if}
{#if keys}<PadKeys target={keys} onclose={closeKeys} />{/if}
{#if pad}<Hints kind={pad} inCall={call.phase !== "idle" || !!party.id} />{/if}
