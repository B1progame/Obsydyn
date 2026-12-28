<script lang="ts">
  import { segDrag } from "../lib/segdrag";
  import { goBack } from "../lib/route.svelte";
  import { onMount, untrack } from "svelte";
  import { createFlow, GOLD, soundOn, type Flow, type Hud, type Mode } from "../lib/flow/engine";
  import { TEXT } from "../lib/flow/text";
  import { tx, type Lang } from "../lib/i18n.svelte";
  import { challenge } from "../lib/game/challenge";
  import { discover } from "../lib/eggs/found.svelte";
  import { playFilm, playing, stopFilm } from "../lib/eggs2/play.svelte";
  import { t as tr } from "../lib/i18n.svelte";

  let { lang = "en", paused = false, friends = [], onexit = () => goBack(), expose, onrun }: {
    lang?: Lang; paused?: boolean; friends?: { id: string; displayName: string }[]; onexit?: () => void; expose?: (game: Flow) => void; onrun?: (on: boolean) => void;
  } = $props();
  const t = $derived(lang === "de" || lang === "en" ? TEXT[lang] : (Object.fromEntries(Object.entries(TEXT.en).map(([k, v]) => [k, tx(TEXT.de[k as keyof typeof TEXT.de], v)])) as unknown as (typeof TEXT)["en"]));

  let root: HTMLElement, canvas: HTMLCanvasElement;
  let game: Flow | undefined = $state();
  let sound = $state(soundOn());
  let input = $state<"touch" | "mouse" | "pad">(matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");
  let hud = $state<Hud>({ phase: "title", paused: false, mode: "daily", score: 0, mult: 1, charge: 0, gates: 0, pures: 0, metres: 0, best: 0, newBest: false, stage: 0, flat: false });

  let picking = $state(false);
  $effect(() => { if (hud.phase !== "over") picking = false; });
  $effect(() => { game?.lock(picking); });
  // after a golden flight, never during one; flying again (pad, keys) puts the film away
  let cheered = false;
  $effect(() => {
    const over = hud.phase === "over";
    untrack(() => {
      if (!over) { cheered = false; if (playing.film === "score") stopFilm(); }
      else if (!cheered) { cheered = true; if (hud.score >= GOLD) playFilm("score"); }
    });
  });
  function key(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    if (picking) picking = false;
    else if (hud.phase !== "play" && !hud.paused) onexit();
  }

  // tells the app while a run is on, for the parents' lock
  const running = $derived(hud.phase === "play");
  $effect(() => { onrun?.(running); });
  onMount(() => {
    const g = createFlow(canvas, root, (h) => (hud = h), () => discover("game"));
    root.focus();
    game = g;
    expose?.(g);
    const pad = () => (input = "pad");
    addEventListener("gamepadconnected", pad);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("gamepadconnected", pad); document.body.style.overflow = scroll; g.destroy(); onrun?.(false); };
  });
  $effect(() => { game?.hold(paused); });

  const pick = (m: Mode) => game?.menu(m);
  function toggle() { sound = !sound; game?.setSound(sound); }
  const n = (v: number) => v.toLocaleString(lang);
</script>

<svelte:window onkeydown={key} />

<div class="flow" role="dialog" aria-modal="true" tabindex="-1" bind:this={root} data-phase={hud.phase} aria-label="{t.name}: {t.game}">
  <canvas bind:this={canvas} aria-hidden="true"></canvas>

  <!-- a click must not leave focus behind, or the next Space would press the button again -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="bar" onmousedown={(e) => e.preventDefault()}>
    <button class="round" aria-label={t.leave} onclick={onexit}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <span class="grow"></span>
    <button class="round" aria-label={sound ? t.soundOn : t.soundOff} aria-pressed={sound} onclick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {#if sound}<path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a8 8 0 010 11" />{:else}<path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />{/if}
      </svg>
    </button>
    {#if hud.phase === "play" && !hud.paused}
      <button class="round" aria-label={t.pauseBtn} onclick={() => game?.pause()}>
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
  {:else if hud.phase === "title"}
    <section class="title">
      <h1>{t.name}</h1>
      <p>{t.hint}</p>
      <div class="modes" use:segDrag data-ui role="group">
        <button aria-pressed={hud.mode === "daily"} onclick={() => pick("daily")}>{t.daily}</button>
        <button aria-pressed={hud.mode === "endless"} onclick={() => pick("endless")}>{t.endless}</button>
      </div>
      <p class="how">{t[input]}</p>
      <p class="best">{#if hud.best}{t.best} <b>{n(hud.best)}</b>{:else}&nbsp;{/if}</p>
      {#if hud.flat}<p class="how">{t.flat}</p>{/if}
    </section>
  {:else}
    <section class="end" role="status">
      <div class="card" data-ui={picking ? true : undefined}>
        {#if picking}
          <p class="label">{tr("play.who")}</p>
          <div class="friends">{#each friends as f (f.id)}<button class="menu" onclick={() => challenge(f.id, "flow", hud.score)}>{f.displayName}</button>{/each}</div>
          <p class="small">{tr("play.notSent")}</p>
          <button class="menu" onclick={() => (picking = false)}>{tr("play.back")}</button>
        {:else}
        <p class="label" class:fresh={hud.newBest}>{hud.newBest ? t.newBest : hud.mode === "daily" ? t.daily : t.endless}</p>
        <strong>{n(hud.score)}</strong>
        <dl>
          <div><dt>{t.metres}</dt><dd>{n(hud.metres)}</dd></div>
          <div><dt>{t.gates}</dt><dd>{n(hud.gates)}</dd></div>
          <div><dt>{t.pure}</dt><dd>{n(hud.pures)}</dd></div>
          <div><dt>{t.best}</dt><dd>{n(hud.best)}</dd></div>
        </dl>
        <div class="choices">
          {#if friends.length && hud.score}<button class="menu" onclick={() => (picking = true)}>{tr("play.challenge")}</button>{/if}
          <button class="menu" onclick={() => game?.menu()}>{t.home}</button>
        </div>
        {/if}
      </div>
      <p class="how">{input === "touch" ? t.again : t.againKey}</p>
    </section>
  {/if}

  {#if hud.paused}
    <section class="pause">
      <h2>{t.paused}</h2>
      <button class="primary" onclick={() => game?.resume()}>{t.resume}</button>
      <button class="menu" onclick={() => game?.menu()}>{t.home}</button>
    </section>
  {/if}
</div>

<style>
  .flow { position: fixed; inset: 0; z-index: 20; overflow: hidden; outline: none; background: #05030c; color: #f3f4f8; font-family: var(--font, system-ui), sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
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

  h1, h2, p, dl, dd { margin: 0; }
  .title { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center; padding: max(76px, 11vh) 24px max(30px, env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(3, 2, 10, 0.8), transparent 34%, transparent 68%, rgba(3, 2, 10, 0.85) 92%); animation: fade 0.5s; }
  h1 { font-size: clamp(62px, 15vmin, 150px); line-height: 1; font-weight: 180; letter-spacing: 0.22em; padding-left: 0.22em; background: linear-gradient(178deg, #fff 30%, #a9bcff 70%, #8f6bff); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 0 28px rgba(140, 120, 255, 0.5)); }
  .title > p:not(.how, .best) { font-size: clamp(16px, 2.4vmin, 21px); max-width: 30ch; text-wrap: balance; }
  .modes { display: flex; padding: 4px; border-radius: 999px; gap: 4px; margin-top: auto; }
  .modes button { padding: 0 20px; min-height: 44px; border-radius: 999px; font-size: 15px; color: #c3c7d6; white-space: nowrap; }
  .modes { --sd-pill: #e9edff; --sd-ink: #0a0d1c; --sd-off: #c3c7d6; }
  .modes button[aria-pressed="true"] { background: #e9edff; color: #0a0d1c; font-weight: 600; }
  .how { font-size: 14px; color: #b9bdcc; max-width: 34ch; text-wrap: balance; }
  .best { font-size: 14px; color: #b9bdcc; }
  .best b { color: #fff; font-variant-numeric: tabular-nums; margin-left: 4px; }

  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 64px 20px 20px; text-align: center; background: radial-gradient(ellipse at center, rgba(3, 2, 10, 0.25), rgba(3, 2, 10, 0.72)); animation: fade 0.25s; }
  .card { display: flex; flex-direction: column; align-items: center; gap: 10px; width: min(360px, 100%); padding: 22px 22px 16px; border-radius: 30px; animation: rise 0.45s cubic-bezier(0.2, 0.9, 0.24, 1.1); }
  .label { font-size: 14px; color: #c3c7d6; }
  .label.fresh { color: #cfe0ff; font-weight: 600; text-shadow: 0 0 16px #7f9bff; }
  .card strong { font-size: 62px; line-height: 1.05; font-weight: 220; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
  dl { display: grid; grid-template-columns: repeat(4, 1fr); width: 100%; padding: 12px 0 4px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  dt { font-size: 12px; color: #a9aebf; }
  dd { font-size: 17px; font-variant-numeric: tabular-nums; }
  .menu { min-height: 44px; padding: 0 26px; border-radius: 999px; font-size: 15px; flex: none; }
  .choices { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .friends { display: flex; flex-direction: column; gap: 8px; width: 100%; max-height: 32vh; overflow: auto; touch-action: pan-y; }
  .small { font-size: 12px; color: #a9aebf; }

  .pause { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: rgba(3, 2, 10, 0.62); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); animation: fade 0.2s; }
  h2 { font-size: 34px; font-weight: 220; letter-spacing: 0.08em; }
  .primary { min-height: 52px; min-width: 190px; border-radius: 999px; background: #e9edff; color: #0a0d1c; font-weight: 600; }

  @keyframes fade { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(18px) scale(0.96); } }
  @media (max-height: 520px) {
    .title { gap: 6px; padding-top: 14px; padding-bottom: 12px; }
    h1 { font-size: 54px; }
    .modes { margin-top: 2px; }
    .score { top: 8px; flex-direction: row; justify-content: center; }
    .end { flex-direction: column; gap: 8px; padding: 8px; }
    .card { gap: 4px; padding: 12px 20px; }
    .card strong { font-size: 44px; }
  }
  @media (min-width: 1900px) and (min-height: 1000px) { .bar, .score, .title, .end, .pause { zoom: 1.45; } }
  @media (prefers-reduced-motion: reduce) { .card, .mult b { animation: none; } }
  @media (prefers-reduced-transparency: reduce) { .round, .modes, .card, .menu { background: #171922; -webkit-backdrop-filter: none; backdrop-filter: none; } }
</style>
