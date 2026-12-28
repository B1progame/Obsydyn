<script lang="ts">
  // Orbit: hold to dive at a planet, let go to drift out. One finger.
  import { onMount, untrack } from "svelte";
  import { goBack } from "../lib/route.svelte";
  import { createOrbit, soundOn, type Orbit, type Hud } from "../lib/orbit/engine";
  import type { Mode } from "../lib/orbit/best";
  import { challenge } from "../lib/game/challenge";
  import { t, i18n } from "../lib/i18n.svelte";

  let { paused = false, quiet = false, seed, friends = [], onexit = () => goBack(), expose, onrun }: {
    paused?: boolean; quiet?: boolean; seed?: number; friends?: { id: string; displayName: string }[]; onexit?: () => void; expose?: (game: Orbit) => void; onrun?: (on: boolean) => void;
  } = $props();

  let root: HTMLElement, canvas: HTMLCanvasElement;
  let game: Orbit | undefined = $state();
  let sound = $state(soundOn());
  let input = $state<"touch" | "mouse" | "pad">(matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");
  let hud = $state<Hud>({ phase: "title", paused: false, mode: "daily", score: 0, mult: 1, charge: 0, motes: 0, closes: 0, worlds: 0, world: 0, topChain: 0, gate: false, missed: 0, best: 0, newBest: false, cause: "", seed: 0, flat: false });

  let picking = $state(false);
  $effect(() => { if (hud.phase !== "over") picking = false; });
  $effect(() => { game?.lock(picking); });
  function key(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    if (picking) picking = false;
    else if (hud.phase !== "play" && !hud.paused) onexit();
  }

  // tells the app while a run is on, for the parents' lock
  const running = $derived(hud.phase === "play");
  $effect(() => { onrun?.(running); });
  onMount(() => {
    const g = createOrbit(canvas, root, (h) => (hud = h), untrack(() => seed));
    root.focus();
    game = g;
    expose?.(g);
    (root as HTMLElement & { orbit?: Orbit }).orbit = g; // the browser check reads the game from here
    const pad = () => (input = "pad");
    addEventListener("gamepadconnected", pad);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("gamepadconnected", pad); document.body.style.overflow = scroll; g.destroy(); onrun?.(false); };
  });
  $effect(() => { game?.mute(quiet); });
  $effect(() => { game?.hold(paused); });

  const pick = (m: Mode) => game?.menu(m);
  function toggle() { sound = !sound; game?.setSound(sound); }
  const n = (v: number) => v.toLocaleString(i18n.lang);
  const send = (friend: string) => challenge(friend, "orbit", hud.score, hud.seed);
  const modeName = (m: Mode) => t("orbit." + m);
</script>

<svelte:window onkeydown={key} />

<div class="orbit" role="dialog" aria-modal="true" tabindex="-1" bind:this={root} data-phase={hud.phase} aria-label="Orbit: {t('orbit.game')}">
  <canvas bind:this={canvas} aria-hidden="true"></canvas>

  <!-- a click must not leave focus behind, or the next Space would press the button again -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="bar" onmousedown={(e) => e.preventDefault()}>
    <button class="round leave" aria-label={t("orbit.leave")} onclick={onexit}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <span class="grow"></span>
    <button class="round sound" aria-label={t(sound ? "orbit.soundOn" : "orbit.soundOff")} aria-pressed={sound} onclick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {#if sound}<path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a8 8 0 010 11" />{:else}<path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />{/if}
      </svg>
    </button>
    {#if hud.phase === "play" && !hud.paused}
      <button class="round pause-btn" aria-label={t("orbit.pause")} onclick={() => game?.pause()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>
      </button>
    {/if}
  </div>

  {#if hud.phase === "play"}
    <div class="score" aria-live="off">
      <strong>{n(hud.score)}</strong>
      <span class="mult" class:on={hud.mult > 1}>
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <circle cx="22" cy="22" r="19" />
          <circle class="arc" cx="22" cy="22" r="19" pathLength="1" stroke-dasharray="{hud.charge} 1" />
        </svg>
        {#key hud.mult}<b>&times;{hud.mult}</b>{/key}
      </span>
    </div>
    {#if hud.gate}<p class="cue">{t("orbit.gate")}</p>{/if}
  {:else if hud.phase === "title"}
    <section class="title">
      <h1>Orbit</h1>
      <p class="lead">{t("orbit.hint")}</p>
      {#if hud.mode === "friend"}
        <p class="friend">{t("orbit.friend")}</p>
      {:else}
        <div class="modes" data-ui role="group">
          <button aria-pressed={hud.mode === "daily"} onclick={() => pick("daily")}>{t("orbit.daily")}</button>
          <button aria-pressed={hud.mode === "endless"} onclick={() => pick("endless")}>{t("orbit.endless")}</button>
        </div>
      {/if}
      <p class="how">{t("orbit." + input)}</p>
      <p class="best">{#if hud.best}{t("orbit.best")} <b>{n(hud.best)}</b>{:else}&nbsp;{/if}</p>
    </section>
  {:else}
    <section class="end" role="status">
      <div class="card" data-ui={picking ? true : undefined}>
        {#if picking}
          <p class="label">{t("play.who")}</p>
          <div class="friends">{#each friends as f (f.id)}<button class="menu" onclick={() => send(f.id)}>{f.displayName}</button>{/each}</div>
          <p class="small">{t("play.notSent")}</p>
          <button class="menu" onclick={() => (picking = false)}>{t("play.back")}</button>
        {:else}
          <p class="label" class:fresh={hud.newBest}>{hud.newBest ? t("orbit.newBest") : modeName(hud.mode)}</p>
          <strong class:long={hud.score >= 1_000_000}>{n(hud.score)}</strong>
          <p class="small">{t("orbit.lost." + (hud.cause || "crash"))}</p>
          <dl>
            <div><dt>{t("orbit.worlds")}</dt><dd>{n(hud.worlds + 1)}</dd></div>
            <div><dt>{t("orbit.motes")}</dt><dd>{n(hud.motes)}</dd></div>
            <div><dt>{t("orbit.closes")}</dt><dd>{n(hud.closes)}</dd></div>
            <div><dt>{t("orbit.best")}</dt><dd>{hud.mode === "friend" ? "–" : n(hud.best)}</dd></div>
          </dl>
          <div class="choices">
            <button class="menu primary again" onclick={() => game?.start()}>{t("orbit.retry")}</button>
            {#if friends.length && hud.score}<button class="menu challenge" onclick={() => (picking = true)}>{t("play.challenge")}</button>{/if}
            <button class="menu home" onclick={() => game?.menu()}>{t("orbit.menu")}</button>
          </div>
        {/if}
      </div>
      <p class="how">{input === "touch" ? t("orbit.again") : t("orbit.againKey")}</p>
    </section>
  {/if}

  {#if hud.paused}
    <section class="pause">
      <h2>{t("orbit.paused")}</h2>
      <button class="primary resume" onclick={() => game?.resume()}>{t("orbit.resume")}</button>
      <button class="menu" onclick={() => game?.menu()}>{t("orbit.menu")}</button>
    </section>
  {/if}
</div>

<style>
  .orbit { position: fixed; inset: 0; z-index: 20; overflow: hidden; outline: none; background: #020208; color: #f3f4f8; font-family: var(--font, system-ui), sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; -webkit-tap-highlight-color: transparent; }
  button:focus-visible { outline: 2px solid #b9c8ff; outline-offset: 2px; }

  .bar { position: absolute; z-index: 3; top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right)); display: flex; gap: 10px; pointer-events: none; }
  .bar button { pointer-events: auto; }
  .grow { flex: 1; }
  .round, .modes, .card, .menu {
    background: linear-gradient(158deg, rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.035) 45%, rgba(255, 255, 255, 0.07));
    -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 0 0 1px rgba(255, 255, 255, 0.07), 0 14px 36px -16px rgba(0, 0, 0, 0.8);
  }
  .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; }
  .round svg { width: 21px; height: 21px; }

  .score { position: absolute; top: max(64px, calc(env(safe-area-inset-top) + 56px)); left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; }
  .score strong { font-size: clamp(34px, 6vmin, 60px); font-weight: 250; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; text-shadow: 0 0 24px rgba(160, 180, 255, 0.55), 0 2px 12px #000; }
  .mult { position: relative; width: 44px; height: 44px; display: grid; place-items: center; opacity: 0; transition: opacity 0.3s; }
  .mult.on, .mult:has(.arc:not([stroke-dasharray="0 1"])) { opacity: 1; }
  .mult svg { position: absolute; inset: 0; transform: rotate(-90deg); stroke: rgba(255, 255, 255, 0.16); stroke-width: 2; }
  .mult .arc { stroke: #cfe0ff; transition: stroke-dasharray 0.25s; }
  .mult b { font-size: 15px; font-weight: 600; animation: pop 0.35s cubic-bezier(0.2, 0.9, 0.24, 1.4); }
  @keyframes pop { from { transform: scale(1.7); } }
  .cue { position: absolute; bottom: max(30px, env(safe-area-inset-bottom)); left: 0; right: 0; text-align: center; font-size: 14px; color: #ffe6bd; text-shadow: 0 0 14px rgba(255, 190, 110, 0.7), 0 1px 6px #000; pointer-events: none; animation: fade 0.4s; }

  h1, h2, p, dl, dd { margin: 0; }
  .title { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; padding: max(72px, 10vh) 24px max(26px, env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(2, 2, 8, 0.86), transparent 36%, transparent 62%, rgba(2, 2, 8, 0.9) 90%); animation: fade 0.5s; }
  h1 { font-size: clamp(58px, 14vmin, 140px); line-height: 1; font-weight: 170; letter-spacing: 0.2em; padding-left: 0.2em; background: linear-gradient(178deg, #fff 30%, #a9bcff 70%, #8f6bff); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 0 28px rgba(140, 120, 255, 0.5)); }
  .lead { color: #f3f4f8; font-size: clamp(16px, 2.4vmin, 21px); max-width: 28ch; text-wrap: balance; text-shadow: 0 1px 8px #000; }
  .modes, .friend { margin-top: auto; }
  .modes { display: flex; padding: 4px; border-radius: 999px; gap: 4px; }
  .modes button { padding: 0 20px; min-height: 44px; border-radius: 999px; font-size: 15px; color: #c3c7d6; white-space: nowrap; }
  .modes button[aria-pressed="true"] { background: #e9edff; color: #0a0d1c; font-weight: 600; }
  .friend { font-size: 15px; font-weight: 600; color: #ffe6bd; }
  .how { font-size: 14px; color: #c3c7d6; max-width: 34ch; text-wrap: balance; text-shadow: 0 1px 6px #000; }
  .best { font-size: 14px; color: #c3c7d6; }
  .best b { color: #fff; font-variant-numeric: tabular-nums; margin-left: 4px; }

  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; padding: 64px max(20px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left)); text-align: center; background: radial-gradient(ellipse at center, rgba(2, 2, 8, 0.3), rgba(2, 2, 8, 0.74)); animation: fade 0.25s; }
  .card { display: flex; flex-direction: column; align-items: center; gap: 8px; width: min(370px, 100%); padding: 20px 20px 18px; border-radius: 30px; animation: rise 0.45s cubic-bezier(0.2, 0.9, 0.24, 1.1); }
  .label { font-size: 14px; color: #c3c7d6; }
  .label.fresh { color: #ffe6bd; font-weight: 600; text-shadow: 0 0 16px rgba(255, 190, 110, 0.7); }
  .card strong { font-size: 60px; line-height: 1.05; font-weight: 200; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
  .card strong.long { font-size: 42px; }
  dl { display: grid; grid-template-columns: repeat(4, 1fr); width: 100%; padding: 12px 0 6px; margin-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  dt { font-size: 12px; color: #a9aebf; hyphens: auto; }
  dd { font-size: 17px; font-variant-numeric: tabular-nums; }
  .menu { min-height: 44px; padding: 0 22px; border-radius: 999px; font-size: 15px; flex: none; }
  .choices { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .choices .again { width: 100%; }
  .friends { display: flex; flex-direction: column; gap: 8px; width: 100%; max-height: 32vh; overflow: auto; touch-action: pan-y; }
  .small { font-size: 13px; color: #a9aebf; }

  .pause { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: rgba(2, 2, 8, 0.62); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); animation: fade 0.2s; }
  h2 { font-size: 34px; font-weight: 220; letter-spacing: 0.08em; }
  .primary { min-height: 50px; min-width: 190px; border-radius: 999px; background: #e9edff; color: #0a0d1c; font-weight: 600; box-shadow: 0 0 30px -6px rgba(170, 190, 255, 0.7); }

  @keyframes fade { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(18px) scale(0.96); } }
  @media (max-height: 520px) {
    .title { gap: 5px; padding-top: 12px; padding-bottom: 10px; }
    h1 { font-size: 52px; }
    .score { top: 8px; flex-direction: row; justify-content: center; align-items: center; gap: 12px; }
    .cue { bottom: 8px; }
    .end { gap: 0; padding-top: 8px; padding-bottom: 8px; }
    .end > .how { display: none; }
    .card { gap: 3px; padding: 10px 20px 12px; width: min(440px, 100%); }
    .card strong { font-size: 42px; }
    dl { padding: 6px 0 2px; }
    .choices { flex-wrap: nowrap; }
    .choices .again { width: auto; min-width: 130px; }
    .menu { padding: 0 16px; min-height: 42px; }
    .primary { min-height: 42px; min-width: 0; }
  }
  @media (min-width: 1900px) and (min-height: 1000px) { .bar, .score, .title, .end, .pause { zoom: 1.45; } }
  @media (prefers-reduced-motion: reduce) { .card, .mult b { animation: none; } }
  @media (prefers-reduced-transparency: reduce) { .round, .modes, .card, .menu { background: #171922; -webkit-backdrop-filter: none; backdrop-filter: none; } }
</style>
