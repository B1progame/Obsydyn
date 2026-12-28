<script lang="ts">
  import { segDrag } from "../lib/segdrag";
  // Pendel: a crystal on waves of glass. Hold to be heavy and dive down the slopes, let go to fly off the crests.
  import { onMount, untrack } from "svelte";
  import { goBack } from "../lib/route.svelte";
  import { createPendel, soundOn, type Pendel, type Hud } from "../lib/pendel/engine";
  import type { Mode } from "../lib/pendel/best";
  import { challenge } from "../lib/game/challenge";
  import { t, i18n } from "../lib/i18n.svelte";

  let { paused = false, quiet = false, seed, friends = [], onexit = () => goBack(), expose, onrun }: {
    paused?: boolean; quiet?: boolean; seed?: number; friends?: { id: string; displayName: string }[]; onexit?: () => void; expose?: (game: Pendel) => void; onrun?: (on: boolean) => void;
  } = $props();

  let root: HTMLElement, canvas: HTMLCanvasElement;
  let game: Pendel | undefined = $state();
  let sound = $state(soundOn());
  let input = $state<"touch" | "mouse" | "pad">(matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");
  let hud = $state<Hud>({ phase: "title", paused: false, mode: "daily", score: 0, chain: 1, perfects: 0, gates: 0, topChain: 1, metres: 0, best: 0, newBest: false, seed: 0, storm: null, end: "", word: "", points: 0, nth: 0, teach: "" });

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
    const g = createPendel(canvas, root, (h) => (hud = h), untrack(() => seed));
    root.focus();
    game = g;
    expose?.(g);
    (root as HTMLElement & { pendel?: Pendel }).pendel = g; // the browser check reads the game from here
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
  const send = (friend: string) => challenge(friend, "pendel", hud.score, hud.seed);
  const modeName = (m: Mode) => t("pendel." + m);
</script>

<svelte:window onkeydown={key} />

<div class="pendel" role="dialog" aria-modal="true" tabindex="-1" bind:this={root} data-phase={hud.phase} aria-label="{t('pendel.name')}: {t('pendel.game')}">
  <canvas bind:this={canvas} aria-hidden="true"></canvas>

  <!-- a click must not leave focus behind, or the next Space would press the button again -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="bar" onmousedown={(e) => e.preventDefault()}>
    <button class="round leave" aria-label={t("pendel.leave")} onclick={onexit}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <span class="grow"></span>
    <button class="round sound" aria-label={t(sound ? "pendel.soundOn" : "pendel.soundOff")} aria-pressed={sound} onclick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {#if sound}<path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a8 8 0 010 11" />{:else}<path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />{/if}
      </svg>
    </button>
    {#if hud.phase === "play" && !hud.paused}
      <button class="round pause-btn" aria-label={t("pendel.pause")} onclick={() => game?.pause()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>
      </button>
    {/if}
  </div>

  {#if hud.phase === "play"}
    {#if hud.storm !== null}
      <div class="front" style:opacity={Math.max(0, Math.min(1, 1 - hud.storm / 80))} class:close={hud.storm < 34}></div>
      <p class="meter" class:close={hud.storm < 34}>{t("pendel.storm")}<i><b style:width="{Math.min(100, (hud.storm / 80) * 100)}%"></b></i><span>{hud.storm} m</span></p>
    {/if}
    <div class="score" aria-live="off">
      <strong class:million={hud.score > 999999} class:gold={hud.chain >= 5}>{n(hud.score)}</strong>
      <span class="mult" class:on={hud.chain > 1} class:gold={hud.chain >= 5}>
        {#key hud.chain}<b>×{hud.chain}</b>{/key}
      </span>
    </div>
    {#if hud.word}
      {#key hud.nth}
        <p class="word" class:world={hud.word.startsWith("w")} class:bad={hud.word === "hit" || hud.word === "close"} class:soft={hud.word === "rough"} class:gold={hud.word === "perfect"} role="status">
          {t("pendel.say." + hud.word)}{hud.word === "perfect" ? " ×" + hud.chain : ""}{#if hud.word === "rough"}<small>{t("pendel.say.roughHow")}</small>{/if}{#if hud.points}<b>+{n(hud.points)}</b>{/if}
        </p>
      {/key}
    {/if}
    {#if hud.teach}<p class="teach" class:now={hud.teach === "hold"}>{t("pendel.teach." + hud.teach)}</p>{/if}
  {:else if hud.phase === "title"}
    <section class="title">
      <h1 class:lengthy={t("pendel.name").length > 6}>{t("pendel.name")}</h1>
      <p class="lead">{t("pendel.hint")}</p>
      {#if hud.mode === "friend"}
        <p class="friend">{t("pendel.friend")}</p>
      {:else}
        <div class="modes" use:segDrag data-ui role="group">
          <button aria-pressed={hud.mode === "daily"} onclick={() => pick("daily")}>{t("pendel.daily")}</button>
          <button aria-pressed={hud.mode === "endless"} onclick={() => pick("endless")}>{t("pendel.endless")}</button>
        </div>
      {/if}
      <p class="note">{t(hud.mode === "daily" ? "pendel.dailyNote" : hud.mode === "endless" ? "pendel.endlessNote" : "pendel.friendNote")}</p>
      <p class="how">{t("pendel." + input)}</p>
      <p class="best">{#if hud.best}{t("pendel.best")} <b>{n(hud.best)}</b>{:else}&nbsp;{/if}</p>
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
          <p class="label" class:fresh={hud.newBest}>{hud.newBest ? t("pendel.newBest") : modeName(hud.mode)}</p>
          <strong>{n(hud.score)}</strong>
          {#if hud.end}<p class="cause">{t("pendel.end." + hud.end)}</p>{/if}
          <dl>
            <div><dt>{t("pendel.way")}</dt><dd>{n(hud.metres)} m</dd></div>
            <div><dt>{t("pendel.perfects")}</dt><dd>{n(hud.perfects)}</dd></div>
            <div><dt>{t("pendel.topChain")}</dt><dd>×{hud.topChain}</dd></div>
            <div><dt>{t("pendel.best")}</dt><dd>{hud.mode === "friend" ? "–" : n(hud.best)}</dd></div>
          </dl>
          <div class="choices">
            <button class="menu primary again" onclick={() => game?.start()}>{t("pendel.retry")}</button>
            {#if friends.length && hud.score}<button class="menu challenge" onclick={() => (picking = true)}>{t("play.challenge")}</button>{/if}
            <button class="menu home" onclick={() => game?.menu()}>{t("pendel.menu")}</button>
          </div>
        {/if}
      </div>
      <p class="how">{input === "touch" ? t("pendel.again") : t("pendel.againKey")}</p>
    </section>
  {/if}

  {#if hud.paused}
    <section class="pause">
      <h2>{t("pendel.paused")}</h2>
      <button class="primary resume" onclick={() => game?.resume()}>{t("pendel.resume")}</button>
      <button class="menu" onclick={() => game?.menu()}>{t("pendel.menu")}</button>
    </section>
  {/if}
</div>

<style>
  .pendel { position: fixed; inset: 0; z-index: 20; overflow: hidden; outline: none; background: #020208; color: #f3f4f8; font-family: var(--font, system-ui), sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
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
  /* blurring a picture that changes every frame costs a slow phone its frame rate */
  .pendel[data-phase="play"] .round { -webkit-backdrop-filter: none; backdrop-filter: none; background: rgba(10, 12, 28, 0.42); }
  .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; }
  .round svg { width: 21px; height: 21px; }

  .score { position: absolute; top: max(62px, calc(env(safe-area-inset-top) + 56px)); left: 0; right: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; pointer-events: none; }
  .score strong { font-size: clamp(34px, 7vmin, 60px); font-weight: 220; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; text-shadow: 0 0 24px rgba(160, 180, 255, 0.55), 0 2px 12px #000; }
  .score strong.gold { color: #ffe2aa; text-shadow: 0 0 24px rgba(255, 190, 90, 0.7), 0 2px 12px #000; }
  .score strong.million { font-size: clamp(30px, 6vmin, 52px); }
  .mult { min-width: 54px; height: 30px; display: grid; place-items: center; border-radius: 999px; opacity: 0; transition: opacity 0.3s; box-shadow: inset 0 0 0 1.5px rgba(207, 224, 255, 0.55); }
  .mult.on { opacity: 1; }
  .mult.gold { box-shadow: inset 0 0 0 1.5px #ffd98e, 0 0 18px -4px #ffd98e; color: #ffe2aa; }
  .mult b { font-size: 15px; font-weight: 600; animation: pop 0.35s cubic-bezier(0.2, 0.9, 0.24, 1.4); }
  @keyframes pop { from { transform: scale(1.7); } }
  .word { position: absolute; left: 16px; right: 16px; top: max(178px, 23vh); text-align: center; pointer-events: none; font-size: clamp(18px, 3.4vmin, 28px); font-weight: 500; letter-spacing: 0.04em; text-shadow: 0 0 16px rgba(160, 190, 255, 0.8), 0 1px 8px #000; animation: word 1.3s both; }
  .word b { display: block; font-size: 0.75em; font-weight: 600; color: #ffe2aa; letter-spacing: 0; }
  .word.world { font-size: clamp(26px, 5.4vmin, 48px); font-weight: 200; letter-spacing: 0.18em; animation-duration: 2.6s; }
  .word.bad { color: #ff8ba0; text-shadow: 0 0 16px rgba(255, 60, 100, 0.8), 0 1px 8px #000; }
  .word.gold { color: #ffe2aa; font-size: clamp(22px, 4.2vmin, 34px); font-weight: 700; text-shadow: 0 0 20px rgba(255, 190, 90, 0.9), 0 1px 8px #000; }
  .word.soft { color: #c3c7d6; }
  .word small { display: block; font-size: 0.75em; font-weight: 400; letter-spacing: 0; }
  @keyframes word { from { opacity: 0; transform: translateY(14px) scale(0.92); } 12%, 70% { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-12px); } }
  .teach { position: absolute; left: 0; right: 0; bottom: max(34px, calc(env(safe-area-inset-bottom) + 24px)); margin: 0 auto; width: fit-content; padding: 10px 24px; border-radius: 999px; font-size: 18px; font-weight: 600; pointer-events: none; background: rgba(8, 10, 24, 0.55); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18); }
  .teach.now { background: #ffe2aa; color: #241503; box-shadow: 0 0 30px -4px rgba(255, 200, 110, 0.9); }

  h1, h2, p, dl, dd { margin: 0; }
  .title { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; padding: max(72px, 10vh) 24px max(26px, env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(2, 2, 8, 0.86), transparent 36%, transparent 62%, rgba(2, 2, 8, 0.9) 90%); animation: fade 0.5s; }
  h1 { font-size: clamp(58px, 14vmin, 140px); line-height: 1; font-weight: 170; letter-spacing: 0.2em; padding-left: 0.2em; background: linear-gradient(178deg, #fff 30%, #a9bcff 70%, #8f6bff); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 0 28px rgba(140, 120, 255, 0.5)); }
  h1.lengthy { font-size: clamp(44px, 11vmin, 120px); letter-spacing: 0.14em; padding-left: 0.14em; }
  .lead { color: #f3f4f8; font-size: clamp(16px, 2.4vmin, 21px); max-width: 28ch; text-wrap: balance; text-shadow: 0 1px 8px #000; }
  .modes, .friend { margin-top: auto; }
  .modes { display: flex; padding: 4px; border-radius: 999px; gap: 4px; }
  .modes button { padding: 0 20px; min-height: 44px; border-radius: 999px; font-size: 15px; color: #c3c7d6; white-space: nowrap; }
  .modes { --sd-pill: #e9edff; --sd-ink: #0a0d1c; --sd-off: #c3c7d6; }
  .modes button[aria-pressed="true"] { background: #e9edff; color: #0a0d1c; font-weight: 600; }
  .note { font-size: 14px; font-weight: 600; color: #e9edff; text-shadow: 0 1px 6px #000; }
  .front { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(to right, rgba(70, 8, 110, 0.95), rgba(150, 30, 120, 0.35) 22%, transparent 46%), linear-gradient(to top, rgba(60, 4, 90, 0.7), transparent 30%); transition: opacity 0.3s; }
  .front.close { animation: flicker 1.3s steps(7) infinite; }
  @keyframes flicker { 0%, 100% { filter: brightness(1); } 43% { filter: brightness(2.1); } 57% { filter: brightness(0.8); } }
  .meter { position: absolute; left: 0; right: 0; bottom: max(84px, calc(env(safe-area-inset-bottom) + 74px)); margin: 0 auto; width: fit-content; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px; background: rgba(14, 10, 34, 0.65); color: #d9ccff; font-size: 12px; pointer-events: none; }
  .meter i { width: 90px; height: 5px; border-radius: 9px; background: rgba(255, 255, 255, 0.16); overflow: hidden; }
  .meter i b { display: block; height: 100%; background: #b9a4ff; }
  .meter span { min-width: 3.6em; text-align: right; font-variant-numeric: tabular-nums; }
  .meter.close { background: rgba(80, 6, 40, 0.85); color: #ffd0da; }
  .meter.close i b { background: #ff5a72; }
  .cause { margin: 0; font-size: 13px; color: #c9bdf0; }
  @media (prefers-reduced-motion: reduce) { .front.close { animation: none; } }
  .friend { font-size: 15px; font-weight: 600; color: #ffe6bd; }
  .how { font-size: 14px; color: #c3c7d6; max-width: 34ch; text-wrap: balance; text-shadow: 0 1px 6px #000; }
  .best { font-size: 14px; color: #c3c7d6; }
  .best b { color: #fff; font-variant-numeric: tabular-nums; margin-left: 4px; }

  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; padding: 64px max(20px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left)); text-align: center; background: radial-gradient(ellipse at center, rgba(2, 2, 8, 0.3), rgba(2, 2, 8, 0.74)); animation: fade 0.25s; }
  .card { display: flex; flex-direction: column; align-items: center; gap: 8px; width: min(370px, 100%); padding: 20px 20px 18px; border-radius: 30px; animation: rise 0.45s cubic-bezier(0.2, 0.9, 0.24, 1.1); }
  .label { font-size: 14px; color: #c3c7d6; }
  .label.fresh { color: #ffe6bd; font-weight: 600; text-shadow: 0 0 16px rgba(255, 190, 110, 0.7); }
  .card strong { font-size: 60px; line-height: 1.05; font-weight: 200; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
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
    h1, h1.lengthy { font-size: 50px; }
    .score { top: 8px; flex-direction: row; justify-content: center; align-items: center; gap: 12px; }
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
  @media (min-width: 1900px) and (min-height: 1000px) { .bar, .score, .title, .end, .pause, .word, .teach { zoom: 1.45; } }
  @media (prefers-reduced-motion: reduce) { .card, .mult b { animation: none; } .word { animation-name: fade; } }
  @media (prefers-reduced-transparency: reduce) { .round, .modes, .card, .menu { background: #171922; -webkit-backdrop-filter: none; backdrop-filter: none; } }
</style>
