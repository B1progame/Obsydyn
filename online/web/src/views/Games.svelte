<script lang="ts">
  // "Play": the games, the own PC, Wrapped, the weekly quest and the next game nights.
  import { onMount } from "svelte";
  import { app, nameOf, convName, groupOf } from "../lib/state.svelte";
  import { t, i18n } from "../lib/i18n.svelte";
  import { extras, loadPcs } from "../lib/extras.svelte";
  import { planning, loadPlans, openQuests, myTask } from "../lib/plans.svelte";
  import { dayKey } from "../lib/flow/course";
  import { load as flowBest } from "../lib/flow/ghost";
  import { load as orbitBest } from "../lib/orbit/best";
  import { load as pendelBest } from "../lib/pendel/best";
  import { load as jetBest, clock } from "../lib/jet/best";
  import GameNight from "./GameNight.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import Icon from "../lib/Icon.svelte";

  const day = dayKey();
  const bests = { flow: flowBest("daily", day)?.score ?? 0, orbit: orbitBest("daily", day), pendel: pendelBest("daily", day), jet: jetBest(0, "race")?.time ?? 0 };
  const games = ["jet", "flow", "orbit", "pendel"] as const;
  const title = (g: (typeof games)[number]) => (g === "jet" ? "Redline" : g === "pendel" ? t("pendel.name") : g === "orbit" ? "Orbit" : "Flow");

  onMount(() => {
    loadPcs().catch(() => {});
    loadPlans().catch(() => {});
    if (planning.questsOn) openQuests().catch(() => {});
  });

  const pc = $derived(extras.pcs.find((p) => p.online) ?? extras.pcs[0]);
  const pcLine = $derived(!pc ? t("play.pcNone") : !pc.online ? pc.data.name : pc.data.running ? t("pc.running", { name: pc.data.running }) : t("pc.idle"));
  const task = $derived(planning.questsOn && planning.task.week ? myTask() : null);
  const invited = $derived(planning.circles.filter((c) => !c.joined).length);
  const nights = $derived(planning.plans.filter((p) => p.at > Date.now() - 3 * 3600_000).sort((a, b) => a.at - b.at).slice(0, 3));
  const date = (ms: number) => new Date(ms).toLocaleString(i18n.lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  // a controller: stick or cross to walk the cards, A to open
  let hub: HTMLElement;
  onMount(() => {
    let raf = 0, was: boolean[] = Array(17).fill(true);
    const pad = () => {
      raf = requestAnimationFrame(pad);
      const p = [...(navigator.getGamepads?.() ?? [])].find((x) => x);
      // under a running game this page is shut: what is held then must not count afterwards
      if (!p || hub.closest("[inert]") || document.querySelector("dialog[open]") || document.documentElement.classList.contains("desk")) { was = Array(17).fill(true); return; }
      const now = p.buttons.map((b) => b.pressed);
      now[14] ||= p.axes[0] < -0.6; now[15] ||= p.axes[0] > 0.6; now[12] ||= p.axes[1] < -0.6; now[13] ||= p.axes[1] > 0.6;
      const hit = (i: number) => now[i] && !was[i];
      const all = [...hub.querySelectorAll<HTMLElement>("a, button:not(:disabled)")], i = all.indexOf(document.activeElement as HTMLElement);
      const step = hit(15) || hit(13) ? 1 : hit(14) || hit(12) ? -1 : 0;
      if (step) all[i < 0 ? 0 : (i + step + all.length) % all.length]?.focus();
      if (hit(0) && i >= 0) all[i].click();
      was = now;
    };
    raf = requestAnimationFrame(pad);
    return () => cancelAnimationFrame(raf);
  });

  // planning starts with "with whom"; then it is the same game night as in the chat
  let choosing = $state(false);
  let conv = $state("");
  const convs = $derived([...app.friends.filter((f) => !f.blocked).map((f) => f.id), ...app.groups.map((g) => g.id)]);
</script>

<h1 class="page-title">{t("nav.games")}</h1>

<div class="hub" bind:this={hub}>
  <section class="games" aria-label={t("arcade.title")}>
    {#each games as g (g)}
      <a class="panel game" href={"#/play/" + g}>
        <!-- a real picture out of the game -->
        <span class="shot" aria-hidden="true"><img src={"/games/" + g + ".webp"} alt="" width="720" height="720" decoding="async" draggable="false" /></span>
        <span class="poster-text">
          <b>{title(g)}</b>
          <span class="line">{t("arcade." + g)}</span>
          <span class="best">{#if bests[g]}{t("orbit.best")} {g === "jet" ? clock(bests[g]) : bests[g].toLocaleString(i18n.lang)}{:else}{t("arcade.new")}{/if}</span>
        </span>
      </a>
    {/each}
  </section>

  <div class="tiles">
    <a class="panel tile-card wide" href="#/pc">
      <span class="row-ic"><Icon name="pc" /></span>
      <span class="meta"><b>{t("pc.title")}</b><span>{#if pc}<span class="led" class:on={pc.online} aria-hidden="true"></span>{/if}{pcLine}</span></span>
      <span class="chev" aria-hidden="true"><Icon name="back" /></span>
    </a>
    <a class="panel tile-card" href="#/wrapped">
      <span class="row-ic"><Icon name="trophy" /></span>
      <span class="meta"><b>Wrapped</b><span>{t("play.wrapped")}</span></span>
    </a>
    <a class="panel tile-card" href="#/quests">
      <span class="row-ic"><Icon name="check" /></span>
      <span class="meta"><b>{t("quest.link")}</b><span>{invited ? t("play.invited") : task ? (planning.task.done ? t("quest.done") : t("quest.kind." + task.kind)) : t(planning.questsOn ? "play.questOpen" : "play.questOff")}</span></span>
      {#if invited}<span class="count">{invited}</span>{/if}
    </a>

    <section class="panel nights-card" aria-label={t("plan.title")}>
      <div class="title-row">
        <h2>{t("play.nights")}</h2>
        <button type="button" class="btn small" disabled={!convs.length} onclick={() => { conv = ""; choosing = true; }}><Icon name="plus" />{t("play.plan")}</button>
      </div>
      {#each nights as p (p.id)}
        <a class="row-item compact" href={"#/chats/" + p.conv}>
          <span class="row-ic"><Icon name="clock" /></span>
          <span class="meta"><b>{p.text?.title || t("plan.title")}</b><span>{date(p.at)} · {groupOf(p.conv) ? convName(p.conv) : nameOf(p.conv)}</span></span>
        </a>
      {:else}<p class="quiet">{t(convs.length ? "play.noNights" : "play.nightsFirst")}</p>{/each}
    </section>
  </div>
</div>

{#if choosing}
  <Sheet title={t(conv ? "plan.title" : "play.with")} onclose={() => (choosing = false)}>
    {#if conv}
      {#key conv}<GameNight {conv} />{/key}
    {:else}
      <div class="choose">
        {#each convs as c (c)}
          <button type="button" class="chip-person" onclick={() => (conv = c)}><Avatar name={convName(c)} id={c} size={28} group={!!groupOf(c)} />{convName(c)}</button>
        {/each}
      </div>
    {/if}
  </Sheet>
{/if}

<style>
  .choose { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
