<script lang="ts">
  import MiniPic from "../pics/MiniPic.svelte";
  import { segDrag } from "../segdrag";
  // Wrapped as a story: tap right or left, hold to pause, swipe down, X or Escape to close. A modal dialog, so a
  // call that rings later opens above it. Only transform and opacity move.
  import { t, i18n } from "../i18n.svelte";
  import { calm } from "../ui.svelte";
  import { call } from "../call.svelte";
  import Icon from "../Icon.svelte";
  import Gem from "../Gem.svelte";
  import { before, bestDay, bestMonth, bestPart, cards, hue, letters, type Year } from "./data";
  import { drawCard, sharePicture, type CardText } from "./card";

  let { years, name = "", who = "", onclose }: { years: Year[]; /** own name, for the share picture */ name?: string; /** whose year, shown on the first card */ who?: string; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let year = $state(years[0].y);
  let index = $state(0);
  let held = $state(false);
  let hidden = $state(document.hidden);
  let note = $state("");
  let busy = $state(false);
  const quiet = calm();
  const r = $derived(years.find((x) => x.y === year) ?? years[0]);
  const deck = $derived(cards(r, years));
  const card = $derived(deck[Math.min(index, deck.length - 1)]);
  const paused = $derived(held || hidden || (call.phase !== "idle" && !call.mini));
  const lang = $derived(i18n.lang === "de" ? "de-DE" : i18n.lang === "en" ? "en-GB" : i18n.lang);

  const fmt = (n: number) => Math.round(n).toLocaleString(lang);
  const amount = (secs: number) => (secs >= 5400 ? { n: fmt(secs / 3600), unit: t("wr.hours") } : { n: fmt(Math.max(1, secs / 60)), unit: t("wr.minutes") });
  const short = (secs: number) => (secs >= 3600 ? t("wr.h", { n: fmt(secs / 3600) }) : t("wr.min", { n: fmt(Math.max(1, secs / 60)) }));
  const month = (i: number, style: "long" | "narrow" = "long") => new Date(2024, i, 15).toLocaleDateString(lang, { month: style });
  /** Monday = 0; 1 January 2024 was a Monday */
  const weekday = (i: number, style: "long" | "narrow" = "long") => new Date(2024, 0, 1 + i, 12).toLocaleDateString(lang, { weekday: style });
  const clock = (h: number) => new Date(2024, 0, 1, h).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const day = (ms: number) => new Date(ms).toLocaleDateString(lang, { day: "numeric", month: "long" });
  const PARTS = ["wr.part.morning", "wr.part.afternoon", "wr.part.evening", "wr.part.night"];
  const top = $derived(r.top[0]);
  const prev = $derived(before(r, years));
  /** somebody else's year (a child's, shown to a parent) is not told as "you" */
  const say = (key: string, params?: Record<string, string | number>) => t(who ? key + ".them" : key, params);
  const basis = $derived(who ? t("wr.basis.report") : r.kind === "all" ? t("wr.basis.all") : r.since ? t("wr.basis.since", { date: day(r.since) }) : r.kind === "dated" ? t("wr.basis.dated") : t("wr.basis.year"));

  function step(by: number) {
    note = "";
    const next = index + by;
    if (next >= deck.length) return;
    index = Math.max(0, next);
  }
  function choose(y: number) { year = y; index = 0; }

  function modal(node: HTMLDialogElement) {
    const back = document.activeElement as HTMLElement | null;
    node.showModal();
    node.focus();
    return { destroy: () => { node.close(); back?.focus?.(); } };
  }

  // one finger: a short tap turns the card, holding pauses, a pull downwards closes
  let start: { x: number; y: number; at: number; id: number } | null = null;
  let pull = $state(0);
  const onControl = (e: Event) => !!(e.target as HTMLElement).closest("button, a");
  function down(e: PointerEvent) {
    if (onControl(e) || e.button > 0) return;
    start = { x: e.clientX, y: e.clientY, at: performance.now(), id: e.pointerId };
    held = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (start?.id !== e.pointerId) return;
    const dy = e.clientY - start.y;
    pull = dy > 12 && dy > Math.abs(e.clientX - start.x) ? dy : 0;
  }
  function up(e: PointerEvent) {
    if (start?.id !== e.pointerId) return;
    const s = start, dx = e.clientX - s.x, dy = e.clientY - s.y;
    start = null; held = false; pull = 0;
    if (dy > 90 && dy > Math.abs(dx)) return onclose();
    if (Math.abs(dx) > 50) return step(dx < 0 ? 1 : -1);
    if (performance.now() - s.at > 300 || Math.abs(dy) > 12) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    step(e.clientX - box.left < box.width * 0.32 ? -1 : 1);
  }
  function cancel() { start = null; held = false; pull = 0; }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowRight" || e.key === "PageDown") step(1);
    else if (e.key === "ArrowLeft" || e.key === "PageUp") step(-1);
    else if (e.key === " " && !onControl(e)) held = !held;
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function summary(): CardText {
    const a = amount(r.secs), m = bestMonth(r);
    const stats = [];
    if (r.ach) stats.push({ label: t("wr.ach"), value: fmt(r.ach.n) });
    if (m >= 0) stats.push({ label: t("wr.bestMonth"), value: month(m) });
    else if (r.longest) stats.push({ label: t("wr.longest"), value: short(r.longest.secs) });
    return {
      title: "Obsydyn Wrapped", name, year: String(r.y), hours: a.n, hoursLabel: r.kind === "all" ? `${a.unit} · ${t("wr.basis.all")}` : a.unit,
      topLabel: say("wr.top5"), top: r.top.slice(0, 3).map((g) => ({ name: g.name, value: short(g.secs) })), stats,
    };
  }
  async function share() {
    if (busy) return;
    busy = true; note = "";
    try {
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#8aa4ff";
      const how = await sharePicture(drawCard(summary(), accent), `obsydyn-wrapped-${r.y}.png`, r.y);
      note = how === "saved" ? t("wr.saved") : how === "failed" ? t("err.generic") : "";
    } catch { note = t("err.generic"); } finally { busy = false; }
  }
</script>

<svelte:document onvisibilitychange={() => (hidden = document.hidden)} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog class="story" use:modal tabindex="-1" aria-label={"Obsydyn Wrapped " + r.y} oncancel={(e) => { e.preventDefault(); onclose(); }} onkeydown={key}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="wstage" class:paused style:transform={pull ? `translateY(${Math.min(pull, 260) * 0.6}px)` : null} style:opacity={pull ? Math.max(0.4, 1 - pull / 420) : null}
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={cancel} oncontextmenu={(e) => e.preventDefault()}>
    <div class="bars" aria-hidden="true">
      {#key `${year}:${index}`}
        {#each deck as _, i}<span><i class:done={i < index || (i === index && (quiet || i === deck.length - 1))} class:run={i === index && !quiet && i < deck.length - 1} onanimationend={() => step(1)}></i></span>{/each}
      {/key}
    </div>
    <header>
      <span class="wmark"><Gem size={22} /><b>Wrapped {r.y}</b></span>
      <button class="round" onclick={onclose} aria-label={t("common.close")}><Icon name="x" /></button>
    </header>

    <div class="body" aria-live="polite">
      {#key `${year}:${index}`}
        <section class="wcard k-{card}">
          {#if card === "intro"}
            <span class="whero"><Gem size="100%" /></span>
            {#if who}<p class="wlead">{who}</p>{/if}
            <h2 class="title">Obsydyn Wrapped</h2>
            <p class="giant">{r.y}</p>
            {#if years.length > 1}
              <div class="years" use:segDrag role="group" aria-label={t("wr.years")}>{#each years as y (y.y)}<button class:on={y.y === r.y} aria-pressed={y.y === r.y} onclick={() => choose(y.y)}>{y.y}</button>{/each}</div>
            {/if}
            <p class="whint">{t("wr.tap")}</p>
          {:else if card === "hours"}
            {@const a = amount(r.secs)}
            <p class="wlead">{say("wr.youPlayed")}</p>
            <p class="giant num">{a.n}</p>
            <h2 class="title">{a.unit}</h2>
            {#if r.secs >= 86400}<p class="sub">{t("wr.fullDays", { n: (r.secs / 86400).toLocaleString(lang, { maximumFractionDigits: 1 }) })}</p>{/if}
            {#if r.sessions}<p class="sub">{t("wr.sessions", { n: fmt(r.sessions), days: fmt(r.days) })}</p>{/if}
            <p class="whint">{basis}</p>
          {:else if card === "top"}
            <p class="wlead">{r.kind === "all" ? t("wr.topAll") : say("wr.topGame")}</p>
            <span class="art" style="--h:{hue(top.name)}">{#if r.cover}<img src={r.cover} alt="" draggable="false" />{:else}{letters(top.name)}{/if}</span>
            <h2 class="title name">{top.name}</h2>
            <p class="sub">{short(top.secs)}</p>
          {:else if card === "list"}
            <h2 class="title">{say("wr.top5")}</h2>
            <ol class="rows">{#each r.top as g, i}<li style="--i:{i}"><b class="pos">{i + 1}</b><MiniPic name={g.name} /><span class="wmeta"><span class="name">{g.name}</span><span class="bar"><i style="transform:scaleX({g.secs / r.top[0].secs})"></i></span></span><span class="val">{short(g.secs)}</span></li>{/each}</ol>
          {:else if card === "months"}
            {@const best = bestMonth(r)}
            <p class="wlead">{t("wr.bestMonth")}</p>
            <h2 class="title">{month(best)}</h2>
            <p class="sub">{short(r.months![best] * 60)}</p>
            <ul class="wchart" aria-label={t("wr.months")}>{#each r.months! as v, i}<li class:on={i === best}><span><i style="transform:scaleY({Math.max(0.02, v / r.months![best])})"></i></span><small aria-hidden="true">{month(i, "narrow")}</small><span class="sr">{month(i)}: {short(v * 60)}</span></li>{/each}</ul>
          {:else if card === "rhythm"}
            {@const d = bestDay(r)}
            {@const p = bestPart(r)}
            {#if d >= 0}
              <p class="wlead">{say("wr.bestDay")}</p>
              <h2 class="title">{weekday(d)}</h2>
              {#if r.weekdays}<ul class="wchart week" aria-hidden="true">{#each r.weekdays as v, i}<li class:on={i === d}><span><i style="transform:scaleY({Math.max(0.03, v / r.weekdays![d])})"></i></span><small>{weekday(i, "narrow")}</small></li>{/each}</ul>{/if}
            {/if}
            {#if p >= 0}
              <div class="wtile"><span>{t("wr.bestTime")}</span><b>{t(PARTS[p])}</b>{#if r.peak >= 0}<small>{t("wr.peak", { time: clock(r.peak) })}</small>{/if}</div>
            {/if}
          {:else if card === "longest"}
            {@const a = amount(r.longest!.secs)}
            <p class="wlead">{t("wr.longest")}</p>
            <p class="giant num">{r.longest!.secs >= 3600 ? (r.longest!.secs / 3600).toLocaleString(lang, { maximumFractionDigits: 1 }) : a.n}</p>
            <h2 class="title">{r.longest!.secs >= 3600 ? t("wr.hoursRow") : a.unit}</h2>
            {#if r.longest!.name}<p class="sub name">{r.longest!.name}</p>{/if}
            {#if r.longest!.at}<p class="whint">{day(r.longest!.at)}</p>{/if}
          {:else if card === "trophies"}
            <p class="wlead">{t("wr.youEarned")}</p>
            <p class="giant num">{fmt(r.ach!.n)}</p>
            <h2 class="title">{t("wr.ach")}</h2>
            {#if r.ach!.rare}<div class="wtile"><span>{t("wr.rarest")}</span><b>{r.ach!.rare.name}</b><small>{r.ach!.rare.game}{r.ach!.rare.pct !== null ? " · " + t("wr.pct", { n: r.ach!.rare.pct.toLocaleString(lang, { maximumFractionDigits: 1 }) }) : ""}</small></div>{/if}
          {:else if card === "compare"}
            {@const max = Math.max(r.secs, prev!.secs)}
            {@const diff = r.secs - prev!.secs}
            <p class="wlead">{t("wr.compare", { year: prev!.y })}</p>
            <h2 class="title">{diff >= 0 ? t("wr.more", { n: short(diff) }) : t("wr.less", { n: short(-diff) })}</h2>
            <ul class="rows versus">{#each [[prev!.y, prev!.secs], [r.y, r.secs]] as [y, s]}<li><b class="pos">{y}</b><span class="wmeta"><span class="bar thick"><i style="transform:scaleX({s / max})"></i></span></span><span class="val">{short(s)}</span></li>{/each}</ul>
            {#if r.y === new Date().getFullYear()}<p class="whint">{t("wr.soFar")}</p>{/if}
          {:else}
            {@const s = summary()}
            <h2 class="title">{say("wr.bye", { year: r.y })}</h2>
            <div class="sum">
              <div class="wbig"><b>{s.hours}</b><span>{s.hoursLabel}</span></div>
              {#if s.top.length}<ol>{#each s.top as g, i}<li><b>{i + 1}</b><span class="name">{g.name}</span></li>{/each}</ol>{/if}
              {#if s.stats.length}<div class="wstats">{#each s.stats as x}<div><b>{x.value}</b><span>{x.label}</span></div>{/each}</div>{/if}
            </div>
            <div class="wact">
              <button class="btn primary" disabled={busy} onclick={share}><Icon name="share" />{t("wr.share")}</button>
              <button class="btn" onclick={() => (index = 0)}>{t("wr.again")}</button>
            </div>
            <p class="whint" role="status">{note}</p>
          {/if}
        </section>
      {/key}
    </div>

    <button class="round wside prev" disabled={index === 0} onclick={() => step(-1)} aria-label={t("wr.prev")}><Icon name="back" /></button>
    <button class="round wside next" disabled={index >= deck.length - 1} onclick={() => step(1)} aria-label={t("wr.next")}><Icon name="back" /></button>
  </div>
</dialog>

<style>
  .story { position: fixed; inset: 0; width: 100%; height: 100%; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; background: #040508; color: var(--ink); outline: none; }
  .story::backdrop { background: #040508; }
  .wstage { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; margin: 0 auto; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    padding: max(10px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
    background: radial-gradient(120% 60% at 15% 0%, color-mix(in srgb, var(--accent) 24%, transparent), transparent 70%), radial-gradient(100% 55% at 100% 100%, color-mix(in srgb, var(--glow-2) 30%, transparent), transparent 72%), #07080c; }
  .bars { display: flex; gap: 4px; }
  .bars span { flex: 1; height: 3px; border-radius: 3px; overflow: hidden; background: var(--well-2); }
  .bars i { display: block; height: 100%; background: var(--ink); transform: scaleX(0); transform-origin: left; }
  .bars i.done { transform: none; }
  .bars i.run { animation: fill 7s linear forwards; }
  .paused .bars i.run { animation-play-state: paused; }
  @keyframes fill { to { transform: scaleX(1); } }
  header { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 6px; }
  .wmark { display: flex; align-items: center; gap: 8px; font-size: 0.9rem; color: var(--muted); }
  .round { display: grid; place-items: center; flex: none; width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid var(--line-2); background: var(--well); color: inherit; cursor: pointer; }
  .round:disabled { opacity: 0.3; cursor: default; }

  .body { flex: 1; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); container-type: size; }
  .wcard { grid-area: 1 / 1; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: min(14px, 1.8cqh); min-width: 0; min-height: 0; padding: 6px 4px; text-align: center; animation: card-in 0.55s var(--ease) both; }
  .wcard > * { flex-shrink: 0; max-width: 100%; margin: 0; animation: rise 0.6s var(--ease) both; }
  .wcard > :nth-child(2) { animation-delay: 0.07s; }
  .wcard > :nth-child(3) { animation-delay: 0.14s; }
  .wcard > :nth-child(4) { animation-delay: 0.21s; }
  .wcard > :nth-child(n + 5) { animation-delay: 0.28s; }
  @keyframes card-in { from { opacity: 0; transform: scale(0.97); } }
  @keyframes rise { from { opacity: 0; transform: translateY(14px); } }
  .wlead { color: var(--muted); font-size: clamp(0.95rem, 4cqmin, 1.15rem); }
  .title { font-size: clamp(1.35rem, min(8cqw, 6.4cqh), 2.4rem); line-height: 1.12; letter-spacing: -0.02em; font-weight: 700; overflow-wrap: anywhere; }
  .giant { font-size: clamp(3rem, min(30cqw, 21cqh), 9rem); line-height: 0.95; font-weight: 800; letter-spacing: -0.045em; font-variant-numeric: tabular-nums; }
  .giant.num { padding-bottom: 0.14em; color: color-mix(in srgb, var(--accent) 55%, var(--ink)); }
  .sub { font-size: clamp(0.95rem, 4.4cqmin, 1.2rem); }
  .whint { color: var(--dim); font-size: 0.85rem; min-height: 1.3em; }
  .name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .whero { width: min(34cqw, 24cqh, 160px); height: min(34cqw, 24cqh, 160px); }
  .years { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .years button { min-width: 64px; min-height: 44px; padding: 0 14px; border-radius: var(--r-full); border: 1px solid var(--line-2); background: var(--well); color: var(--muted); font: inherit; cursor: pointer; }
  .years { --sd-pill: var(--ink); --sd-ink: #07080c; }
  .years button.on { background: var(--ink); border-color: transparent; color: #07080c; font-weight: 600; }
  .art { display: grid; place-items: center; width: min(56cqw, 34cqh, 240px); aspect-ratio: 3 / 4; border-radius: 22px; overflow: hidden; border: 1px solid var(--line-2); box-shadow: var(--depth);
    font-size: min(16cqw, 10cqh, 4rem); font-weight: 800; background: linear-gradient(150deg, hsl(var(--h) 48% 42%), hsl(calc(var(--h) + 50) 55% 16%)); }
  .art img { width: 100%; height: 100%; object-fit: cover; }

  .rows { display: flex; flex-direction: column; gap: min(14px, 2cqh); width: 100%; max-width: 420px; padding: 0; list-style: none; text-align: left; }
  .rows li { display: flex; align-items: center; gap: 12px; min-width: 0; padding: min(12px, 1.6cqh) 14px; border-radius: var(--r-m); background: var(--pane); border: 1px solid var(--line); }
  .pos { min-width: 1.2em; color: var(--accent); font-size: 1.2rem; font-variant-numeric: tabular-nums; }
  .wmeta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .rows .name { font-weight: 600; line-height: 1.25; }
  .bar { height: 4px; border-radius: 4px; overflow: hidden; background: var(--well-2); }
  .bar.thick { height: 14px; border-radius: 8px; }
  .bar i { display: block; height: 100%; background: var(--accent); transform-origin: left; }
  .val { color: var(--muted); font-size: 0.9rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .versus { margin-top: 2cqh; }

  .wchart { display: flex; align-items: stretch; gap: 5px; width: 100%; max-width: 420px; height: min(38cqh, 230px); padding: 0; list-style: none; }
  .wchart li { flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .wchart li > span:first-child { flex: 1; display: flex; align-items: flex-end; overflow: hidden; border-radius: 6px; background: var(--well); }
  .wchart i { display: block; width: 100%; height: 100%; border-radius: 6px; background: color-mix(in srgb, var(--accent) 42%, transparent); transform-origin: bottom; }
  .wchart li.on i { background: var(--accent); }
  .wchart small { color: var(--dim); font-size: 0.72rem; }
  .wchart li.on small { color: var(--ink); }
  .wchart.week { height: min(24cqh, 150px); gap: 8px; }

  .wtile { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; max-width: 420px; padding: 14px 18px; border-radius: var(--r-l); background: var(--pane); border: 1px solid var(--line-2); box-shadow: var(--shine); overflow-wrap: anywhere; }
  .wtile span, .wtile small { color: var(--muted); font-size: 0.85rem; }
  .wtile b { font-size: 1.3rem; }

  .sum { display: flex; flex-direction: column; gap: min(12px, 1.6cqh); width: 100%; max-width: 420px; padding: min(18px, 2.4cqh) 18px; border-radius: var(--r-l); background: var(--pane); border: 1px solid var(--line-2); box-shadow: var(--shine); text-align: left; }
  .sum .wbig { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; }
  .sum .wbig b { font-size: min(3rem, 9cqh); line-height: 1; letter-spacing: -0.03em; }
  .sum .wbig span, .wstats span { color: var(--muted); font-size: 0.82rem; }
  .sum ol { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
  .sum li { display: flex; gap: 10px; min-width: 0; }
  .sum li b { color: var(--accent); }
  .sum li .name { -webkit-line-clamp: 1; line-clamp: 1; }
  .wstats { display: flex; gap: 20px; }
  .wstats div { display: flex; flex-direction: column; min-width: 0; }
  .wact { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }

  /* the previous and next buttons: for the keyboard and screen readers on a phone, visible beside the stage on a wide screen */
  .wside { position: absolute; top: 50%; opacity: 0; pointer-events: none; }
  .wside:focus-visible { opacity: 1; pointer-events: auto; }
  .wside:disabled { opacity: 0; }
  .prev { left: 8px; }
  .next { right: 8px; }
  .next :global(svg) { transform: scaleX(-1); }

  @media (min-width: 700px) and (min-height: 560px) {
    .story[open] { display: grid; place-items: center; }
    .wstage { width: 460px; height: min(860px, 100dvh - 40px); padding: 18px 22px 22px; border-radius: 30px; border: 1px solid var(--line-2); box-shadow: var(--depth), var(--shine); }
    .wside { opacity: 1; pointer-events: auto; top: calc(50% - 22px); }
    .wside:disabled { opacity: 0.3; }
    .prev { left: -68px; }
    .next { right: -68px; }
  }
  /* a phone on its side: smaller type and two columns where a card is tall */
  @media (max-height: 500px) {
    header { margin-top: 2px; }
    .wcard { gap: 6px; }
    .whero { width: 20cqh; height: 20cqh; }
    .giant { font-size: min(34cqh, 7rem); }
    .whint { min-height: 0; font-size: 0.78rem; }
    .wcard.k-top { display: grid; grid-template-columns: auto minmax(0, 22rem); align-content: center; justify-content: center; column-gap: 24px; text-align: left; }
    .wcard.k-top .art { grid-row: 1 / span 3; width: auto; height: 82cqh; }
    .wcard.k-top .wlead { align-self: end; }
    .wcard.k-top .sub { align-self: start; }
    .rows { max-width: 620px; gap: 4px; }
    .rows li { padding: 4px 12px; }
    .rows .name { -webkit-line-clamp: 1; line-clamp: 1; }
    .wcard.k-list .rows { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .wchart { max-width: 620px; height: 46cqh; }
    .wchart.week { height: 26cqh; }
    .wtile { padding: 6px 14px; }
    .wtile b { font-size: 1.05rem; }
    .sum { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; max-width: 620px; padding: 8px 16px; }
    .sum .wbig b { font-size: 2rem; }
  }
  @media (prefers-reduced-motion: reduce) { .wcard, .wcard > * { animation: none; } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
