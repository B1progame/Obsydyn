<script lang="ts">
  import { segDrag } from "../lib/segdrag";
  import { parents, loadChildren, loadReports, linkChild, unlinkChild, inviteParent, removeParent, answerInvite, rangeDays, series, topItems, achievements, fmtDuration } from "../lib/parents.svelte";
  import { app } from "../lib/state.svelte";
  import { shortCheck } from "../lib/crypto";
  import { seedSample } from "../lib/sample";
  import { t, errText, i18n } from "../lib/i18n.svelte";
  import { ApiError } from "../lib/api";
  import Bars from "../lib/Bars.svelte";
  import Rank from "../lib/Rank.svelte";
  import Icon from "../lib/Icon.svelte";
  import Empty from "../lib/Empty.svelte";
  import Skeleton from "../lib/Skeleton.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import { fromChild } from "../lib/wrapped/data";
  import { onMount } from "svelte";

  type Tab = "overview" | "games" | "apps" | "wrapped" | "store";
  const tabs: Tab[] = ["overview", "games", "apps", "wrapped", "store"];
  let tab = $state<Tab>("overview");
  let range = $state<"day" | "week" | "month">("week");
  let linking = $state(false);
  let code = $state("");
  let nick = $state("");
  let error = $state("");
  let info = $state("");
  let busy = $state(false);
  const sampleOk = $derived(!app.demo && (import.meta.env.DEV || import.meta.env.VITE_DEMO === "1" || location.hostname === "localhost" || location.hostname === "127.0.0.1"));

  const child = $derived(parents.children.find((c) => c.id === parents.selected));
  const days = $derived(rangeDays(range === "day" ? 1 : range === "week" ? 7 : 30));
  const data = $derived(series(days));
  const gTotal = $derived(data.reduce((a, d) => a + d.games, 0));
  const aTotal = $derived(data.reduce((a, d) => a + d.apps, 0));
  const ach = $derived(achievements(days));
  const fd = (s: number) => fmtDuration(s, t("family.hours"), t("family.min"));
  const hours = (s: number) => Math.round(s / 3600).toLocaleString(i18n.lang);
  const wrapped = $derived(parents.wrapped[0]);
  const storyYears = $derived(parents.wrapped.map(fromChild).filter((y) => y !== null));
  let story = $state(false);
  const loadStory = () => import("../lib/wrapped/Story.svelte");
  const chart = $derived(range === "day" ? series(rangeDays(7)) : data);
  const weekday = (name: string) => {
    const i = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(name);
    return i < 0 ? name : new Date(Date.UTC(2023, 0, 1 + i, 12)).toLocaleDateString(i18n.lang, { weekday: "long" });
  };
  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.lang, { day: "numeric", month: "short" });
  const stamp = (ms: number | null) => ms ? new Date(ms).toLocaleString(i18n.lang, { dateStyle: "short", timeStyle: "short" }) : t("family.never");

  async function link(e: Event) {
    e.preventDefault(); error = ""; info = ""; busy = true;
    try {
      const r = await linkChild(code, nick.trim());
      info = t("family.linked", { check: shortCheck(r.appPub) });
      code = ""; nick = "";
    } catch (err) { error = errText(err instanceof ApiError ? err.code : "generic"); } finally { busy = false; }
  }
  async function sample() {
    busy = true; error = "";
    try { const id = await seedSample("Mia"); await loadChildren(); parents.selected = id; await loadReports(); }
    catch { error = t("err.generic"); } finally { busy = false; }
  }
  // invitations and the other parents change on their devices, not on this one
  onMount(() => { if (!app.demo) loadChildren().catch(() => {}); });

  let parentsOpen = $state(false);
  const me = $derived(app.user?.id);
  const others = $derived(child ? app.friends.filter((f) => !f.blocked && !child.parents.some((p) => p.id === f.id)) : []);
  const names = $derived(child?.parents.filter((p) => !p.pending).map((p) => p.displayName || p.username).join(", ") ?? "");
  async function act(run: () => Promise<unknown>) {
    error = ""; busy = true;
    try { await run(); } catch (err) { error = errText(err instanceof ApiError ? err.code : "generic"); } finally { busy = false; }
  }
  function drop(id: string, name: string, pending: boolean) {
    if (child && (pending || confirm(t("family.parents.removeConfirm", { name })))) { const c = child.id; act(() => removeParent(c, id)); }
  }
  function leave() {
    if (child && me && confirm(t("family.parents.leaveConfirm", { name: child.nickname }))) { const c = child.id; parentsOpen = false; act(() => removeParent(c, me)); }
  }
  async function pick(id: string) { parents.selected = id; error = ""; try { await loadReports(); } catch (err) { error = errText(err instanceof ApiError ? err.code : "generic"); } }
  async function unlink() { if (child && confirm(t("family.unlinkConfirm", { name: child.nickname }))) { const c = child.id; await act(() => unlinkChild(c)); } }
</script>

<a class="btn small back self-start" href="#/profile"><Icon name="back" />{t("nav.profile")}</a>
<div class="title-row">
  <h1 class="page-title">{t("family.title")}</h1>
  <button class="btn small" onclick={() => { linking = true; info = ""; error = ""; }}><Icon name="plus" />{t("family.addChild")}</button>
</div>

{#each parents.invites as i (i.childId)}
  <section class="panel">
    <p>{t("family.invite.title", { from: i.from.displayName || i.from.username, name: i.nickname })}</p>
    <div class="end-row">
      <button class="btn small" disabled={busy} onclick={() => act(() => answerInvite(i.childId, false))}>{t("family.invite.decline")}</button>
      <button class="btn small primary" disabled={busy} onclick={() => act(() => answerInvite(i.childId, true))}>{t("family.invite.accept")}</button>
    </div>
  </section>
{/each}
{#if error && !linking && !parentsOpen}<p class="err" role="alert">{error}</p>{/if}

{#if parents.children.length}
  <div class="family-bar">
    <div class="seg" use:segDrag role="group" aria-label={t("family.children")}>
      {#each parents.children as c (c.id)}<button aria-pressed={c.id === parents.selected} class:on={c.id === parents.selected} onclick={() => pick(c.id)}>{c.nickname}</button>{/each}
    </div>
    <p class="quiet">{t("family.lastSync", { when: stamp(child?.lastUpload ?? null) })}<br />{t("family.sub")}</p>
  </div>
  {#if child}
    <div class="family-bar">
      <p class="quiet">{t("family.parents")}: {names}</p>
      <button class="btn small" onclick={() => { parentsOpen = true; error = ""; }}><Icon name="users" />{t("family.parents.manage")}</button>
    </div>
  {/if}
  <div class="family-bar">
    <div class="tabs" use:segDrag role="tablist" aria-label={t("family.views")}>
      {#each tabs as k}<button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k)}>{t("family.tab." + k)}</button>{/each}
    </div>
    {#if tab === "overview" || tab === "games" || tab === "apps"}
      <div class="seg" use:segDrag role="group" aria-label={t("family.period")}>{#each ["day", "week", "month"] as r}<button aria-pressed={range === r} class:on={range === r} onclick={() => (range = r as typeof range)}>{t("family.range." + r)}</button>{/each}</div>
    {/if}
  </div>
  {#if parents.unreadable}<p class="quiet">{t("family.old")}</p>{/if}

  {#if parents.loading}<Skeleton rows={5} />
  {:else if tab === "overview"}
    <div class="kpis">
      <div class="kpi lead-kpi"><span>{t("family.gamesTime")}</span><b>{fd(gTotal)}</b></div>
      <div class="kpi"><span>{t("family.appsTime")}</span><b>{fd(aTotal)}</b></div>
      <div class="kpi"><span>{t("family.avg")}</span><b>{fd(gTotal / days.length)}</b></div>
      <div class="kpi"><span>{t("family.achievements")}</span><b>{ach.length}</b></div>
    </div>
    <section class="panel">
      <h2>{t("family.chartTitle")}</h2>
      <Bars data={chart} labelA={t("family.gamesTime")} labelB={t("family.appsTime")} labelLimit={t("family.limit")} unit={t("family.hours") === "h" ? "h" : " h"} />
    </section>
    <div class="columns even">
      <section class="panel"><h2>{t("family.topGames")}</h2>
        {#if gTotal}<Rank items={topItems(days, "games", 4)} format={fd} />{:else}<Empty icon="clock" text={t("family.noData")} />{/if}
      </section>
      <section class="panel"><h2>{t("family.recentAch")}</h2>
        {#each ach.slice(0, 5) as a}<div class="row-item compact"><span class="row-ic"><Icon name="trophy" /></span><span class="meta"><b>{a.name}</b><span>{a.game}</span></span><span class="side"><time>{date(a.at)}</time></span></div>{:else}<Empty icon="trophy" text={t("family.noData")} />{/each}
      </section>
    </div>
  {:else if tab === "games"}
    <div class="columns even">
      <section class="panel"><h2>{t("family.games")}</h2>
        <p class="figure">{fd(gTotal)}</p>
        {#if gTotal}<Rank items={topItems(days, "games", 20)} format={fd} />{:else}<Empty icon="clock" text={t("family.noData")} />{/if}
      </section>
      <section class="panel"><h2>{t("family.achievements")}</h2>
        {#each ach as a}<div class="row-item compact"><span class="row-ic"><Icon name="trophy" /></span><span class="meta"><b>{a.name}</b><span>{a.game}</span></span><span class="side"><time>{date(a.at)}</time></span></div>{:else}<Empty icon="trophy" text={t("family.noData")} />{/each}
      </section>
    </div>
  {:else if tab === "apps"}
    <section class="panel"><h2>{t("family.allApps")}</h2>
      <p class="figure">{fd(aTotal)}</p>
      <p class="quiet">{t("family.appsNote")}</p>
      {#if aTotal}<Rank items={topItems(days, "apps", 20)} format={fd} />{:else}<Empty icon="clock" text={t("family.noData")} />{/if}
    </section>
  {:else if tab === "wrapped"}
    {#if wrapped}
      {#if storyYears.length}<button class="btn primary" onclick={() => (story = true)}>{t("wr.story")}</button>{/if}
      {#if story}{#await loadStory() then s}<s.default years={storyYears} who={child?.nickname ?? ""} onclose={() => (story = false)} />{/await}{/if}
      <section class="wrapped">
        <p>{t("family.wrapped.year", { year: wrapped.year })}</p>
        <p class="huge">{hours(wrapped.gamesSeconds)} <small>{t("family.hours")}</small></p>
        <p>{t("family.wrapped.games")}</p>
      </section>
      <div class="kpis">
        <div class="kpi"><span>{t("family.wrapped.apps")}</span><b>{hours(wrapped.appsSeconds)} {t("family.hours")}</b></div>
        <div class="kpi"><span>{t("family.wrapped.ach")}</span><b>{wrapped.achievements}</b></div>
        <div class="kpi"><span>{t("family.wrapped.longest")}</span><b>{fd(wrapped.longestSessionSeconds)}</b></div>
        <div class="kpi"><span>{t("family.wrapped.day")}</span><b>{weekday(wrapped.busiestDay)}</b></div>
      </div>
      <section class="panel"><h2>{t("family.topGames")}</h2><Rank items={wrapped.topGames} format={(s) => hours(s) + " " + t("family.hours")} /></section>
    {:else}<section class="panel"><Empty icon="trophy" text={t("family.wrapped.none")} /></section>{/if}
  {:else if parents.store}
    <div class="columns">
      <div class="col"><section class="panel"><h2>{t("family.store.library")}</h2>
        {#each parents.store.library as g (g.id)}<div class="row-item compact"><span class="meta"><b>{g.name}</b><span>{g.source}</span></span>{#if g.installed}<span class="tag">{t("family.store.installed")}</span>{/if}</div>{:else}<Empty icon="info" text={t("family.store.none")} />{/each}
      </section></div>
      <div class="col">
        <section class="panel"><h2>{t("family.store.requests")}</h2>{#each parents.store.requests as r}<div class="row-item compact"><span class="meta"><b>{r.name}</b></span><span class="side"><time>{date(r.at)}</time></span></div>{:else}<p class="quiet">{t("family.store.none")}</p>{/each}</section>
        <section class="panel"><h2>{t("family.store.wishlist")}</h2>{#each parents.store.wishlist as g}<div class="row-item compact"><span class="meta"><b>{g.name}</b></span></div>{:else}<p class="quiet">{t("family.store.none")}</p>{/each}</section>
      </div>
    </div>
  {:else}<section class="panel"><Empty icon="info" text={t("family.store.none")} /></section>{/if}

  {#if child?.owner}<div class="end-row"><button class="btn small danger" onclick={unlink}>{t("family.unlink")}</button></div>{/if}
{:else if app.loading}<Skeleton rows={4} />
{:else}
  <section class="panel">
    <Empty icon="family" text={t("family.empty")}>
      <button class="btn primary" onclick={() => (linking = true)}>{t("family.addChild")}</button>
      {#if sampleOk}<button class="btn" disabled={busy} onclick={sample}>{t("family.sample")}</button>{/if}
    </Empty>
  </section>
{/if}

{#if parentsOpen && child}
  <Sheet title={t("family.parents")} onclose={() => (parentsOpen = false)}>
    <div class="stack">
      <p class="hint">{t("family.parents.sub", { n: parents.max })}</p>
      <div>
        {#each child.parents as p (p.id)}
          <div class="row-item compact">
            <span class="meta"><b>{p.displayName || p.username}</b><span>@{p.username}{#if p.pending} · {t("family.parents.waiting")}{:else if p.owner} · {t("family.parents.first")}{/if}</span></span>
            {#if child.owner && p.id !== me}<span class="side"><button class="btn small" disabled={busy} onclick={() => drop(p.id, p.displayName || p.username, p.pending)}>{t(p.pending ? "family.parents.withdraw" : "family.parents.remove")}</button></span>{/if}
          </div>
        {/each}
      </div>
      {#if child.owner && child.parents.length < parents.max}
        <h3>{t("family.parents.add")}</h3>
        <p class="hint">{t(others.length ? "family.parents.pick" : "family.parents.noFriends")}</p>
        <div>
          {#each others as f (f.id)}
            <div class="row-item compact">
              <span class="meta"><b>{f.displayName || f.username}</b><span>@{f.username}</span></span>
              <span class="side"><button class="btn small" disabled={busy} onclick={() => act(() => inviteParent(child.id, f.id))}>{t("family.parents.invite")}</button></span>
            </div>
          {/each}
        </div>
      {/if}
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      {#if child.parents.filter((p) => !p.pending).length > 1}<button class="btn small danger self-start" onclick={leave}>{t("family.parents.leave")}</button>{/if}
    </div>
  </Sheet>
{/if}

{#if linking}
  <Sheet title={t("family.addChild")} onclose={() => (linking = false)}>
    <form class="stack" onsubmit={link}>
      <p class="hint">{t("family.linkHelp")}</p>
      <div class="field"><label for="cc">{t("family.code")}</label><input id="cc" class="input mono" bind:value={code} placeholder="ABCD-EFGH" maxlength="9" autocapitalize="characters" spellcheck="false" /></div>
      <div class="field"><label for="cn">{t("family.nickname")}</label><input id="cn" class="input" bind:value={nick} maxlength="30" /></div>
      <button class="btn primary big" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length < 8 || !nick.trim()}>{t("family.link")}</button>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      {#if info}<p class="good" role="status">{info}</p>{/if}
    </form>
  </Sheet>
{/if}
