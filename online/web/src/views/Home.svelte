<script lang="ts">
  import { extras } from "../lib/extras.svelte";
  import { onMount } from "svelte";
  import { net } from "../lib/net";
  import { app, nameOf, convName, friendOf, groupOf } from "../lib/state.svelte";
  import { party } from "../lib/party.svelte";
  import { parents, series, rangeDays, achievements, fmtDuration } from "../lib/parents.svelte";
  import { t, when, i18n } from "../lib/i18n.svelte";
  import { ui } from "../lib/ui.svelte";
  import { go } from "../lib/route.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Gem from "../lib/Gem.svelte";
  import Empty from "../lib/Empty.svelte";
  import Skeleton from "../lib/Skeleton.svelte";
  import { season } from "../lib/wrapped/data";
  const wrapYear = season();

  let clockNow = $state(new Date());
  let ping = $state(net.ping);
  onMount(() => { const iv = setInterval(() => { clockNow = new Date(); ping = net.ping; }, 1000); return () => clearInterval(iv); });
  const hour = $derived(clockNow.getHours());
  const online = $derived(app.friends.filter((f) => app.online[f.id]));
  const recent = $derived(Object.entries(app.last).filter(([id]) => friendOf(id) || groupOf(id)).sort((a, b) => b[1].at - a[1].at).slice(0, 4));
  const week = $derived(series(rangeDays(7)));
  const today = $derived(week[week.length - 1]);
  const peak = $derived(Math.max(1, ...week.map((d) => d.games)));
  const child = $derived(parents.children.find((c) => c.id === parents.selected));
  const rooms = $derived(party.rooms);

  // the four ways in, each with what is going on there right now
  const unread = $derived(Object.values(app.unread).reduce((a, b) => a + b, 0));
  const quick = $derived<[string, string, string, string, boolean][]>([
    ["party", "party", rooms.length ? "home.partyOpen" : "party.start", rooms.length ? t("home.q.open", { n: rooms.length }) : t("home.q.talk"), rooms.length > 0],
    ["chats", "chat", "nav.chats", unread ? t("home.q.unread", { n: unread }) : t("home.q.read"), unread > 0],
    ["friends", "users", "nav.friends", app.incoming.length ? t("home.q.asks", { n: app.incoming.length }) : app.friends.length ? t("home.q.friends", { n: app.friends.length }) : t("home.q.add"), app.incoming.length > 0],
    ["family", "family", "nav.family", parents.invites.length ? t("family.invite.waiting") : child ? child.nickname : t("home.q.child"), parents.invites.length > 0],
  ]);

  const steps = $derived([
    ["#/friends", "users", app.friends.length ? "home.s.more" : "home.s.friend", "home.s.friendText"],
    ...(app.user?.isAdmin ? [["#/admin", "key", "home.s.invite", "home.s.inviteText"]] : []),
    ["#/family", "family", "home.familyLink", "home.s.childText"],
    ["#/settings/notifications", "bell", "home.s.notify", "home.s.notifyText"],
  ]);

  // only things that really happened
  const activity = $derived.by(() => {
    const out: { key: string; icon: string; text: string; at: number; href: string }[] = [];
    for (const r of app.incoming) out.push({ key: "r" + r.id, icon: "users", text: t("home.a.request", { name: r.displayName }), at: 0, href: "#/friends" });
    for (const r of rooms) if (r.id !== party.id) out.push({ key: "p" + r.id, icon: "party", text: t("home.a.party", { name: nameOf(r.host) }), at: 0, href: "#/party" });
    for (const c of app.calls) if (friendOf(c.peer)) out.push({ key: "c" + c.at, icon: "phone", text: t(c.missed ? "home.a.missed" : "home.a.call", { name: nameOf(c.peer) }), at: c.at, href: "#/chats/" + c.peer });
    for (const [id, m] of recent) if (!m.mine) out.push({ key: "m" + id, icon: "chat", text: t("home.a.msg", { name: nameOf(m.from) }), at: m.at, href: "#/chats/" + id });
    if (child) for (const a of achievements(rangeDays(7)).slice(0, 2)) out.push({ key: "a" + a.at + a.name, icon: "trophy", text: t("home.a.ach", { name: child.nickname, ach: a.name }), at: Math.min(Date.parse(a.at), Date.now()), href: "#/family" });
    return out.sort((a, b) => (a.at === 0 ? -1 : b.at === 0 ? 1 : b.at - a.at)).slice(0, 5);
  });
</script>

<section class="stage">
  <span class="stage-light" aria-hidden="true"></span>
  <div class="hello">
    <h1 class:longname={(app.user?.displayName ?? "").split(/[\s-]+/).some((w) => w.length > 9)}><span>{t(hour < 5 ? "home.night" : hour < 11 ? "home.morning" : hour < 18 ? "home.hello" : "home.evening")}</span> <b>{app.user?.displayName ?? ""}</b></h1>
    <p class="live"><span class="led" class:on={app.connected} aria-hidden="true"></span>{online.length ? t(online.length === 1 ? "home.live1" : "home.live", { n: online.length }) : t(app.connected ? "conn.online" : "conn.offline")}{#if ping !== null}<span class="ping">{ping} ms</span>{/if}</p>
  </div>
  <div class="gem-clock" aria-hidden="true">
    <div class="gem-turn"><Gem size="100%" live second={clockNow.getSeconds()} /></div>
    <p><b>{clockNow.toLocaleTimeString(i18n.lang, { hour: "2-digit", minute: "2-digit" })}</b><span class="date"><span>{clockNow.toLocaleDateString(i18n.lang, { weekday: "long" })},</span> <span>{clockNow.toLocaleDateString(i18n.lang, { day: "numeric", month: "long" })}</span></span></p>
  </div>
  <nav class="cut" aria-label={t("home.quick")}>
    {#each quick as [to, icon, label, note, hot] (to)}
      <a href={"#/" + to} class:hot><Icon name={icon} /><span><b>{t(label)}</b><small>{note}</small></span></a>
    {/each}
  </nav>
</section>

{#if app.loading}
  <Skeleton rows={4} />
{:else}
  {#if online.length}
    <section class="online" aria-label={t("home.online")}>
      <h2>{t("home.online")}</h2>
      <div class="online-row">
        {#each online as f (f.id)}
          <button onclick={() => (ui.profile = f.id)}><Avatar name={f.displayName} id={f.id} size={68} online /><span>{f.displayName}</span></button>
        {/each}
      </div>
    </section>
  {/if}

  <div class="columns">
    <div class="col">
      {#if !recent.length && !activity.length}
        <!-- nothing has happened yet: offer the next useful things instead of empty boxes -->
        <section class="panel">
          <h2>{t("home.start")}</h2>
          {#each steps as [href, icon, title, text] (href)}
            <a class="row-item step-row" {href}><span class="row-ic"><Icon name={icon} /></span><span class="meta"><b>{t(title)}</b><span>{t(text)}</span></span></a>
          {/each}
        </section>
      {:else}
        <section class="panel">
          <h2>{t("home.continue")}</h2>
          {#each recent as [id, m] (id)}
            <a class="row-item" href={"#/chats/" + id}>
              <Avatar name={convName(id)} {id} group={!!groupOf(id)} online={app.online[id]} />
              <span class="meta"><b>{convName(id)}</b><span>{m.mine ? t("chat.you") + ": " : ""}{m.text}</span></span>
              <span class="side"><time>{when(m.at)}</time>{#if app.unread[id]}<span class="count">{app.unread[id]}</span>{/if}</span>
            </a>
          {:else}<Empty icon="chat" text={t("home.noChats")}><a class="btn small" href="#/chats">{t("nav.chats")}</a></Empty>{/each}
        </section>
        {#if activity.length}
          <section class="panel">
            <h2>{t("home.activity")}</h2>
            {#each activity as a (a.key)}
              <a class="row-item compact" href={a.href}><span class="row-ic"><Icon name={a.icon} /></span><span class="meta"><b class="plain">{a.text}</b></span>{#if a.at}<span class="side"><time>{when(a.at)}</time></span>{/if}</a>
            {/each}
          </section>
        {/if}
      {/if}
    </div>

    <div class="col">
      <section class="panel">
        <h2>{t("home.party")}</h2>
        {#if rooms[0]}
          {@const joined = rooms[0].members.filter((m) => m.joined)}
          <p class="big-line">{rooms[0].host === app.user?.id ? t("party.mine") : t("party.from", { name: nameOf(rooms[0].host) })}</p>
          <div class="stacked">{#each joined as m (m.id)}<Avatar name={m.displayName} id={m.id} size={40} />{/each}<span class="quiet">{t("party.of", { n: joined.length })}</span></div>
          <button class="btn primary" onclick={() => go("party")}>{t("home.partyOpen")}</button>
        {:else}
          <p class="quiet">{t("home.partyNone")}</p>
          <button class="btn primary" onclick={() => go("party")}>{t("party.start")}</button>
        {/if}
      </section>

      {#if wrapYear}
        <a class="panel link-panel" href="#/wrapped">
          <h2>Wrapped</h2>
          <p class="quiet">{t("wr.home", { year: wrapYear })}</p>
        </a>
      {/if}

      {#if extras.pcs.length}
        {@const mine = extras.pcs.find((p) => p.online) ?? extras.pcs[0]}
        <a class="panel link-panel" href="#/pc">
          <h2>{t("pc.title")}</h2>
          <p class="big-line">{mine.data.name}</p>
          <p class="quiet">{mine.online ? (mine.data.running ? t("pc.running", { name: mine.data.running }) : t("pc.online")) : t("pc.lastSeen", { time: when(mine.at) })}</p>
        </a>
      {/if}

      <a class="panel link-panel" href="#/family">
        <h2>{t("home.family")}</h2>
        {#if child && today}
          <p class="big-line">{child.nickname}</p>
          <p class="figure">{fmtDuration(today.games, t("family.hours"), t("family.min"))}</p>
          <p class="quiet">{t("family.gamesTime")}</p>
          <div class="spark" aria-hidden="true">{#each week as d}<i style="transform:scaleY({Math.max(0.06, d.games / peak)})"></i>{/each}</div>
        {:else}<p class="quiet">{t("home.familyNone")}</p><span class="link">{t("home.familyLink")}</span>{/if}
      </a>
    </div>
  </div>
{/if}
