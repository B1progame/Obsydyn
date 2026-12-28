<script lang="ts">
  // The own PC: its screen, its room on the drives, what it is loading and what can be started there.
  import { onMount } from "svelte";
  import { extras, loadPcs, startOnPc, type Pc, type PcGame } from "../lib/extras.svelte";
  import { t, when, i18n } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import { segDrag } from "../lib/segdrag";
  import Icon from "../lib/Icon.svelte";
  import Gem from "../lib/Gem.svelte";
  import Skeleton from "../lib/Skeleton.svelte";
  import PcCover from "./PcCover.svelte";
  import { myPcState, successMs, loadPicture, picture, SLOW_MS } from "../lib/pclink/state";

  let chosen = $state("");
  let query = $state("");
  let starting = $state("");
  let picked = $state("");
  const pc = $derived(extras.pcs.find((p) => p.device === chosen) ?? extras.pcs.find((p) => p.online) ?? extras.pcs[0]);
  const games = $derived((pc?.data.games ?? []).filter((g) => g.title.toLowerCase().includes(query.trim().toLowerCase())));
  const selected = $derived(pc?.data.games.find((g) => g.id === picked));
  const running = $derived(pc?.online ? pc.data.running : null);
  /** what the screen shows: what runs, else what is picked */
  const shown = $derived(running ?? selected?.title ?? "");
  const size = (n: number) => n >= 1e12
    ? (n / 1e12).toLocaleString(i18n.lang, { maximumFractionDigits: 2 }) + " TB"
    : (n / 1e9).toLocaleString(i18n.lang, { maximumFractionDigits: n < 1e11 ? 1 : 0 }) + " GB";
  const free = $derived((pc?.data.drives ?? []).reduce((a, d) => a + d.free, 0));
  const drives = $derived((pc?.data.drives ?? []).slice(0, 4).map((d, i) => ({ ...d, used: Math.min(1, Math.max(0, 1 - d.free / (d.total || 1))), r: 54 - i * 12, tone: 1 - i * 0.22 })));
  const hours = (m: number) => (m / 60).toLocaleString(i18n.lang, { maximumFractionDigits: 1 });
  const dlState = (s: string) => (["active", "queued", "paused"].includes(s) ? t("pc.dl." + s) : "");

  // the connecting picture: over the screen until the PC is there, or until it is tapped away
  let Pic = $state.raw(picture.it);
  // only this visit's answer counts: what is remembered from before may be old
  let over = $state(false), fresh = $state(false), failed = $state(false), slow = $state(false);
  const ms = successMs();
  const link = $derived(over ? null : myPcState({ loaded: fresh, failed, slow, pc }));
  let late: ReturnType<typeof setTimeout>;
  function load() {
    failed = slow = false;
    clearTimeout(late);
    late = setTimeout(() => (slow = true), SLOW_MS);
    loadPcs().then(() => (fresh = true), () => { failed = true; if (!Pic && extras.pcsLoaded) toast(t("err.generic")); }).finally(() => clearTimeout(late));
  }
  onMount(() => {
    loadPicture().then((c) => (Pic = c));
    load();
    return () => clearTimeout(late);
  });

  async function start(target: Pc, game: PcGame) {
    if (starting) return;
    starting = game.id;
    const status = await startOnPc(target, game.id);
    starting = "";
    const key = "pc.result." + status;
    toast(t(t(key) === key ? "pc.result.error" : key, { name: game.title }));
  }
</script>

{#snippet screen(state: "off" | "idle" | "game" | "none")}
  <div class="pc-monitor s-{state}">
    <span class="pc-glow" aria-hidden="true"></span>
    <div class="pc-bezel">
      <div class="pc-display">
        {#if state === "game"}
          {#key shown}<div class="pc-art"><PcCover title={shown} wide /></div>{/key}
          <div class="pc-on-screen">{#if running}<span class="chip-live">{t("pc.now")}</span>{/if}<b>{shown}</b></div>
        {:else if state === "idle"}
          <div class="pc-calm" aria-hidden="true">{#each Array(14) as _, i}<i style="left:{(i * 37 + 11) % 97}%;top:{(i * 53 + 7) % 83}%;animation-delay:{(i % 7) * -0.9}s"></i>{/each}<span class="pc-drift"><Gem size="100%" /></span></div>
          <div class="pc-on-screen"><b>{t("pc.idle")}</b></div>
        {:else if state === "off"}
          <div class="pc-dark"><Icon name="pc" /><b>{t("pc.off")}</b></div>
        {:else}
          <div class="pc-dark">
            <svg class="pc-plug" viewBox="0 0 80 32" aria-hidden="true"><path d="M2 16h20M22 8h8a8 8 0 0 1 0 16h-8ZM30 12h6M30 20h6" /><path d="M78 16H58M58 8h-8a8 8 0 0 0 0 16h8Z" /></svg>
            <b>{t("pc.noPc")}</b>
          </div>
        {/if}
      </div>
    </div>
    <span class="pc-neck" aria-hidden="true"></span><span class="pc-foot" aria-hidden="true"></span>
  </div>
{/snippet}

<div class="mypc">
  <a class="btn small back" href="#/games"><Icon name="back" />{t("nav.games")}</a>
  <h1 class="page-title">{t("pc.title")}</h1>

  {#if !extras.pcsLoaded}
    {#if Pic && link}
      <div class="pc-stage"><div class="pc-left"><div class="pc-hero"><div class="pc-screenbox"><Pic phase={link} onretry={load} /></div></div></div></div>
    {:else}<Skeleton rows={4} />{/if}
  {:else if !pc}
    <div class="pc-lonely">
      {@render screen("none")}
      <section class="panel">
        <p>{t("pc.none")}</p>
        <ol class="pc-steps">{#each [1, 2, 3] as n}<li><span>{n}</span>{t("pc.step" + n)}</li>{/each}</ol>
        <a class="btn primary" href="#/link">{t("account.appLink")}</a>
      </section>
    </div>
  {:else}
    {#if extras.pcs.length > 1}
      <div class="seg" use:segDrag role="group" aria-label={t("pc.title")}>{#each extras.pcs as p (p.device)}<button class:on={p.device === pc.device} aria-pressed={p.device === pc.device} onclick={() => { chosen = p.device; picked = ""; }}>{p.data.name}</button>{/each}</div>
    {/if}
    <div class="pc-stage">
      <div class="pc-left">
        <section class="pc-hero" aria-label={pc.data.name}>
          <div class="pc-screenbox">
            {@render screen(!pc.online ? "off" : shown ? "game" : "idle")}
            {#if Pic && link}<Pic phase={link} {ms} over onclose={() => (over = true)} />{/if}
          </div>
          <p class="pc-name"><span class="led" class:on={pc.online} aria-hidden="true"></span><b>{pc.data.name}</b><span>{pc.online ? t("pc.online") : t("pc.lastSeen", { time: when(pc.at) })}</span></p>
          {#if running}<p class="sr" role="status">{t("pc.running", { name: running })}</p>{/if}
        </section>

        {#if selected}
          <div class="pc-startbar" role="group" aria-label={selected.title}>
            <span class="pc-thumb"><PcCover title={selected.title} id={selected.id} /></span>
            <span class="meta"><b>{selected.title}</b><span>{!pc.online ? t("pc.result.pc_offline") : !pc.data.allowStart ? t("pc.startOff") : selected.min ? t("pc.played", { h: hours(selected.min) }) : ""}</span></span>
            <button type="button" class="icon-btn" aria-label={t("common.close")} onclick={() => (picked = "")}><Icon name="x" /></button>
            {#if pc.data.allowStart}<button type="button" class="btn primary pc-start" disabled={!pc.online || !!starting} onclick={() => start(pc, selected)}>{starting === selected.id ? t("pc.starting") : t("pc.start")}</button>{/if}
          </div>
        {:else if pc.data.games.length}
          <p class="pick-hint">{t(!pc.online ? "pc.pickOff" : pc.data.allowStart ? "pc.pick" : "pc.startOff")}</p>
        {/if}

        {#if pc.data.downloads.length}
          <section class="panel pc-downloads">
            <h2>{t("pc.downloads")}</h2>
            {#each pc.data.downloads as d}
              <div class="pc-dl" class:s-active={d.state === "active" && pc.online}>
                <span class="pc-thumb"><PcCover title={d.title} /></span>
                <span class="meta"><b>{d.title}</b><span>{pc.online ? dlState(d.state) : t("pc.dl.stale")}</span></span>
                <span class="pc-pct">{Math.round(d.pct)} %</span>
                <span class="pc-bar" role="progressbar" aria-label={d.title} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(d.pct)}><i style="width:{Math.min(100, d.pct)}%"></i></span>
              </div>
            {/each}
          </section>
        {/if}
      </div>

      <div class="pc-right" class:s-off={!pc.online}>
      <section class="pc-library" aria-label={t("pc.library", { n: pc.data.games.length })}>
        {#if pc.data.games.length}
          <h2>{t("pc.library", { n: pc.data.games.length })}</h2>
          <label class="search"><Icon name="search" /><input id="pc-search" type="search" placeholder={t("pc.search")} aria-label={t("pc.search")} bind:value={query} /></label>
          <ul class="pc-games">
            {#each games as g (g.id)}
              <li>
                <button type="button" class="pc-cover" class:on={picked === g.id} aria-pressed={picked === g.id} onclick={() => (picked = picked === g.id ? "" : g.id)}>
                  <span class="pc-face"><PcCover title={g.title} id={g.id} />{#if running === g.title}<span class="chip-live">{t("pc.now")}</span>{/if}</span>
                  <b>{g.title}</b>
                  {#if g.min}<span>{t("pc.played", { h: hours(g.min) })}</span>{/if}
                </button>
              </li>
            {:else}<li class="pc-empty"><p class="quiet">{t("pc.noMatch")}</p></li>{/each}
          </ul>
        {:else}
          <div class="panel">
            <h2>{t("pc.noGames")}</h2>
            <p class="quiet">{t("pc.howto")}</p>
          </div>
        {/if}
      </section>

        {#if drives.length}
          <section class="panel pc-storage" aria-label={t("pc.storage")}>
            <div class="pc-rings">
              <svg viewBox="0 0 128 128" aria-hidden="true">
                {#each drives as d}
                  <circle cx="64" cy="64" r={d.r} class="pc-track" />
                  <circle cx="64" cy="64" r={d.r} class="pc-fill" style="opacity:{d.tone}" pathLength="100" stroke-dasharray="{d.used * 100} 100" />
                {/each}
              </svg>
            </div>
            <div class="pc-legend">
              <p class="pc-total"><b>{size(free)}</b> {t("pc.freeWord")}</p>
              {#each drives as d}
                <p class="pc-drive" role="meter" aria-label={d.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(d.used * 100)}>
                  <i style="opacity:{d.tone}" aria-hidden="true"></i><b>{d.name}</b><span>{t("pc.free", { free: size(d.free), total: size(d.total) })}</span>
                </p>
              {/each}
            </div>
          </section>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .mypc { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .mypc .page-title { margin: 0; }
  h2 { margin: 0; font-size: 1.05rem; }
  p { margin: 0; }
  .pc-stage, .pc-left, .pc-right { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .pc-lonely { display: flex; flex-direction: column; gap: 20px; width: 100%; max-width: 520px; margin-inline: auto; }

  /* the screen on its stand */
  .pc-screenbox { position: relative; width: 100%; max-width: 520px; }
  .pc-hero { display: flex; flex-direction: column; align-items: center; gap: 12px; min-width: 0; }
  .pc-monitor { position: relative; width: 100%; max-width: 520px; display: flex; flex-direction: column; align-items: center; perspective: 900px; }
  .pc-glow { position: absolute; inset: 6% 4% 14%; border-radius: 40px; background: var(--accent); filter: blur(46px); opacity: 0.28; }
  .off .pc-glow, .pc-none .pc-glow { opacity: 0.07; }
  .pc-bezel { position: relative; width: 100%; padding: 8px; border-radius: 20px; background: linear-gradient(160deg, #3a3e4c, #13151b 40%, #262a35); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 30px 50px -24px #000; transform: rotateX(3deg); }
  .pc-display { position: relative; aspect-ratio: 16 / 9; border-radius: 13px; overflow: hidden; background: #05060a; }
  .pc-display::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(118deg, rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.02) 38%, transparent 38.3%); }
  .pc-neck { width: 16%; max-width: 74px; height: 22px; background: linear-gradient(180deg, #14161d, #2c303c); clip-path: polygon(12% 0, 88% 0, 100% 100%, 0 100%); }
  .pc-foot { width: 36%; max-width: 180px; height: 8px; border-radius: 999px; background: linear-gradient(180deg, #454a59, #1a1d25); box-shadow: 0 10px 18px -6px #000; }
  .pc-art { position: absolute; inset: 0; animation: wake 0.6s var(--ease) backwards; }
  .pc-on-screen { position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 28px 14px 12px; background: linear-gradient(transparent, rgba(0, 0, 0, 0.8)); color: #fff; }
  .pc-on-screen b { font-size: 1.02rem; overflow-wrap: anywhere; }
  .chip-live { padding: 3px 9px; border-radius: 999px; background: var(--good); color: #04130b; font-size: 0.7rem; font-weight: 750; }
  .pc-calm { position: absolute; inset: 0; background: radial-gradient(90% 120% at 50% 110%, color-mix(in srgb, var(--accent) 38%, transparent), transparent 70%), linear-gradient(#070916, #0d1026); }
  .pc-calm i { position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #dfe5ff; opacity: 0.5; animation: twinkle 6s ease-in-out infinite alternate; }
  .pc-drift { position: absolute; left: 50%; top: 40%; width: 17%; translate: -50% -50%; animation: drift 7s ease-in-out infinite alternate; }
  .pc-dark { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--dim); text-align: center; padding: 12px; }
  .pc-dark :global(.ic) { width: 34px; height: 34px; }
  .pc-plug { width: 96px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .pc-name { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 9px; text-align: center; }
  .pc-name b { font-size: 1.15rem; overflow-wrap: anywhere; }
  .pc-name > span:last-child { color: var(--muted); font-size: 0.88rem; }
  .pc-name .led.on { box-shadow: 0 0 10px var(--good); }
  @keyframes wake { from { opacity: 0; transform: scale(1.06); } }
  @keyframes twinkle { to { opacity: 0.08; } }
  @keyframes drift { to { translate: -50% -38%; } }

  /* starting: one bar, over the dock on a phone */
  .pc-startbar { position: fixed; z-index: 9; left: 50%; transform: translateX(-50%); bottom: calc(92px + env(safe-area-inset-bottom) + var(--dock-space, 0px)); width: min(520px, 100% - 20px); display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px 12px; padding: 12px; border-radius: 26px; background: var(--pane-solid), var(--bg); border: 1px solid var(--line-2); box-shadow: var(--shine), var(--lift); animation: rise 0.35s var(--spring-soft) backwards; }
  :global(html[data-dock="left"]) .pc-startbar, :global(html[data-dock="right"]) .pc-startbar { bottom: 14px; }
  :global(.has-live) .pc-startbar { bottom: calc(166px + env(safe-area-inset-bottom)); }
  :global(.kb) .pc-startbar { display: none; }
  .pc-startbar .pc-start { grid-column: 1 / -1; }
  .pc-startbar .meta b { overflow-wrap: anywhere; white-space: normal; }
  .pc-thumb { flex: none; width: 36px; height: 48px; border-radius: 9px; overflow: hidden; }
  .pick-hint { text-align: center; color: var(--muted); font-size: 0.9rem; }
  @keyframes rise { from { opacity: 0; translate: 0 18px; } }

  /* room on all drives in one picture */
  .pc-storage { flex-direction: row; align-items: center; gap: 18px; padding: 18px; }
  .pc-rings { flex: none; width: 116px; }
  .pc-rings svg { display: block; width: 100%; transform: rotate(-90deg); fill: none; stroke-width: 8; }
  .pc-rings .pc-track { stroke: rgba(255, 255, 255, 0.08); }
  .pc-rings .pc-fill { stroke: var(--accent); stroke-linecap: round; }
  .pc-legend { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
  .pc-total b { font-size: 1.55rem; letter-spacing: -0.02em; }
  .pc-total { color: var(--muted); }
  .pc-total b { color: var(--ink); }
  .pc-drive { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 8px; align-items: center; }
  .pc-drive i { width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
  .pc-drive span { grid-column: 2; color: var(--muted); font-size: 0.8rem; }

  .pc-downloads { gap: 14px; padding: 18px; }
  .pc-dl { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 8px 12px; }
  .pc-dl .meta b { white-space: normal; overflow-wrap: anywhere; }
  .pc-pct { font-variant-numeric: tabular-nums; font-weight: 650; }
  .pc-bar { grid-column: 1 / -1; height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .pc-bar i { display: block; height: 100%; border-radius: inherit; background: var(--accent); }
  .pc-dl.s-active .pc-bar i { background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #fff), var(--accent)); background-size: 220% 100%; animation: flow 2.4s linear infinite; }
  @keyframes flow { to { background-position: -220% 0; } }

  /* the library as covers */
  .pc-library { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .search input { flex: 1; min-width: 0; background: none; border: 0; min-height: 44px; }
  .pc-games { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: 16px 12px; }
  .pc-games li { min-width: 0; display: flex; }
  .pc-games .pc-empty { grid-column: 1 / -1; }
  .pc-cover { display: flex; flex-direction: column; gap: 4px; width: 100%; min-width: 0; text-align: left; padding: 0; background: none; border: 0; cursor: pointer; }
  .pc-face { position: relative; display: block; aspect-ratio: 3 / 4; border-radius: 16px; overflow: hidden; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 14px 24px -14px #000; outline: 2px solid transparent; outline-offset: 2px; transition: transform 0.3s var(--spring), outline-color 0.2s; }
  .pc-face::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), inset 0 0 0 1px rgba(255, 255, 255, 0.09); }
  .pc-face .chip-live { position: absolute; left: 6px; top: 6px; }
  .pc-cover:hover .pc-face { transform: translateY(-3px); }
  .pc-cover.on .pc-face { outline-color: var(--ink); transform: translateY(-3px); }
  .pc-cover b { font-size: 0.86rem; font-weight: 560; line-height: 1.25; overflow-wrap: anywhere; }
  .pc-cover > span:last-child { font-size: 0.76rem; color: var(--muted); }
  /* room for the bar below the last row */
  .pc-stage:has(.pc-startbar) { padding-bottom: 130px; }
  .s-off .pc-face { opacity: 0.5; }

  .pc-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .pc-steps li { display: flex; gap: 12px; align-items: baseline; }
  .pc-steps span { flex: none; display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--panel-3); font-size: 0.8rem; font-weight: 650; }

  @media (min-width: 1000px) {
    .pc-stage { display: grid; grid-template-columns: minmax(0, 460px) minmax(0, 1fr); gap: 28px; align-items: start; }
    .pc-startbar, :global(.has-live) .pc-startbar { position: static; transform: none; width: auto; }
    .pc-stage:has(.pc-startbar) { padding-bottom: 0; }
    .pc-startbar { grid-template-columns: auto minmax(0, 1fr) auto auto; }
    .pc-startbar .pc-start { grid-column: auto; }
    .pc-startbar .icon-btn { order: 1; }
    .pc-games { grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); }
  }
  @media (prefers-reduced-motion: reduce) { .pc-art, .pc-calm i, .pc-drift, .pc-startbar, .pc-dl.s-active .pc-bar i { animation: none; } .pc-face { transition: none; } }
</style>
