<script lang="ts">
  // Redline: a jet race down one long course, over sea, under bridges and along the mountains.
  import { onMount, untrack } from "svelte";
  import { goBack } from "../lib/route.svelte";
  import { createJet, emptyHud, soundOn, type Jet, type Hud, type Button, type Quality } from "../lib/jet/engine";
  import { clock } from "../lib/jet/best";
  import { PILOTS } from "../lib/jet/sim";
  import { challenge } from "../lib/game/challenge";
  import { segDrag } from "../lib/segdrag";
  import { t, i18n } from "../lib/i18n.svelte";

  let { paused = false, quiet = false, seed, friends = [], onexit = () => goBack(), onrun }: {
    paused?: boolean; quiet?: boolean; seed?: number; friends?: { id: string; displayName: string }[]; onexit?: () => void; onrun?: (on: boolean) => void;
  } = $props();

  let root: HTMLElement, canvas: HTMLCanvasElement;
  let game: Jet | undefined = $state();
  let sound = $state(soundOn());
  let hud = $state<Hud>(emptyHud());
  let picking = $state(false), tilting = $state(false), help = $state(false), setup = $state(false);
  $effect(() => { if (hud.phase !== "over") picking = false; });
  $effect(() => { if (hud.phase !== "title") { help = false; setup = false; } });
  $effect(() => { game?.lock(picking); });
  const flying = $derived(hud.phase === "race" || hud.phase === "intro" || hud.phase === "finish");
  $effect(() => { onrun?.(flying && !hud.paused); });

  // the controls are shown for the first flights, briefly
  let taught = Number(localStorage.getItem("jet.taught") ?? 0);
  let showKeys = $state(false);
  $effect(() => {
    if (hud.phase !== "intro") return;
    untrack(() => { showKeys = taught < 3; });
    return () => { if (showKeys) { taught++; localStorage.setItem("jet.taught", String(taught)); } };
  });

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      if (picking) picking = false;
      else if (help || setup) help = setup = false;
      else if (!flying && !hud.paused) onexit();
      return;
    }
    if (e.repeat || (e.code !== "Enter" && e.code !== "Space")) return;
    if ((e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    if ((hud.phase === "title" && !help && !setup) || (hud.phase === "over" && !picking)) { e.preventDefault(); game?.start(); }
  }

  onMount(() => {
    const g = createJet(canvas, root, (h) => (hud = h), untrack(() => seed));
    root.focus();
    game = g;
    (root as HTMLElement & { jet?: Jet }).jet = g; // the browser check reads the game from here
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // a controller walks the menus: cross or stick to move, the lower button to press, the right one to go back
    let raf = 0, was: boolean[] = Array(17).fill(true);
    const pad = () => {
      raf = requestAnimationFrame(pad);
      const p = [...(navigator.getGamepads?.() ?? [])].find((x) => x);
      if (!p) { was = Array(17).fill(true); return; }
      const now = p.buttons.map((b) => b.pressed);
      now[14] ||= p.axes[0] < -0.6; now[15] ||= p.axes[0] > 0.6; now[12] ||= p.axes[1] < -0.6; now[13] ||= p.axes[1] > 0.6;
      const menu = hud.paused || hud.phase === "title" || hud.phase === "over";
      if (!menu) { was = now; return; }
      const hit = (i: number) => now[i] && !was[i];
      const all = [...root.querySelectorAll<HTMLElement>("[data-nav] button:not(:disabled)")], i = all.indexOf(document.activeElement as HTMLElement);
      const step = hit(15) || hit(13) ? 1 : hit(14) || hit(12) ? -1 : 0;
      const main = root.querySelector<HTMLElement>("[data-nav] .primary");
      if (step) (all[i < 0 ? 0 : (i + step + all.length) % all.length])?.focus();
      else if (hit(0)) (i >= 0 ? all[i] : main)?.click();
      else if (hit(9) && !hud.paused) main?.click();
      else if (hit(1) && !hud.paused) { if (picking) picking = false; else if (help || setup) help = setup = false; else onexit(); }
      was = now;
    };
    raf = requestAnimationFrame(pad);
    return () => { cancelAnimationFrame(raf); document.body.style.overflow = scroll; g.destroy(); onrun?.(false); };
  });
  $effect(() => { game?.mute(quiet); });
  $effect(() => { game?.hold(paused); });

  function toggle() { sound = !sound; game?.setSound(sound); }
  const send = (friend: string) => challenge(friend, "jet", clock((hud.seed % 10_000_000) / 100), hud.seed);
  const n = (v: number) => v.toLocaleString(i18n.lang);
  const courseName = (c: number) => t("jet.course" + c);
  const ordinal = $derived(t("jet.place", { n: hud.place }));

  // ---------- fingers: a stick where the left thumb lands, buttons under the right one ----------
  let stick = $state<{ id: number; x: number; y: number; dx: number; dy: number } | null>(null);
  const R = 56;
  function stickDown(e: PointerEvent) {
    if (e.pointerType === "mouse" || stick) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    game?.stick(0, 0);
  }
  function stickMove(e: PointerEvent) {
    if (!stick || e.pointerId !== stick.id) return;
    let dx = e.clientX - stick.x, dy = e.clientY - stick.y;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    stick.dx = dx; stick.dy = dy;
    game?.stick(dx / R, -dy / R);
  }
  function stickUp(e: PointerEvent) { if (stick && e.pointerId === stick.id) { stick = null; game?.stick(0, 0); } }
  const hold = (b: Button) => ({
    onpointerdown: (e: PointerEvent) => { e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); game?.button(b, true); },
    onpointerup: () => game?.button(b, false),
    onpointercancel: () => game?.button(b, false),
    onlostpointercapture: () => game?.button(b, false),
  });
  async function tilt() { tilting = (await game?.tilt(!tilting)) ?? false; }
  const keysFor = $derived(
    hud.hand === "touch"
      ? [["jet.k.steer", "jet.t.steer"], ["jet.k.fire", "jet.t.right"], ["jet.k.boost", "jet.t.right"]]
      : hud.hand === "pad"
        ? [["jet.k.steer", "L"], ["jet.k.boost", "R2"], ["jet.k.brake", "L2"], ["jet.k.fire", "A"], ["jet.k.missile", "X"], ["jet.k.flare", "B"], ["jet.k.camera", "Y"]]
        : [["jet.k.steer", "W A S D"], ["jet.k.boost", "Shift"], ["jet.k.brake", "X"], ["jet.k.fire", "jet.t.space"], ["jet.k.missile", "E"], ["jet.k.flare", "Q"], ["jet.k.camera", "C"]],
  );
</script>

<svelte:window onkeydown={key} />

<!-- the sign that is on the button of this controller -->
{#snippet sign(k: string)}
  {#if hud.hand === "pad" && "AXBY".includes(k) && k.length === 1}
    <span class="pad-sign" data-k={k}>
      {#if hud.pad === "ps"}
        <svg viewBox="0 0 24 24" aria-hidden="true">{#if k === "A"}<path d="M7 7l10 10M17 7L7 17" />{:else if k === "B"}<circle cx="12" cy="12" r="6" />{:else if k === "X"}<path d="M7 7h10v10H7z" />{:else}<path d="M12 6l6.5 11h-13z" />{/if}</svg>
      {:else}<b>{k}</b>{/if}
    </span>
  {:else}
    <kbd>{k.startsWith("jet.") ? t(k) : hud.hand === "pad" && hud.pad === "ps" ? k : hud.hand === "pad" ? k.replace("R2", "RT").replace("L2", "LT") : k}</kbd>
  {/if}
{/snippet}

<div class="jet" role="dialog" aria-modal="true" tabindex="-1" bind:this={root} data-phase={hud.phase} data-hand={hud.hand} aria-label="{t('jet.name')}: {t('jet.game')}">
  <canvas bind:this={canvas} aria-hidden="true"></canvas>

  {#if hud.phase === "race" && !hud.paused}
    <!-- what hangs on things out in the world -->
    <div class="world" aria-hidden="true">
      {#each PILOTS as p, i (p.name)}<span class="mark" data-mark={i + 1}><i></i><b>{p.name}</b></span>{/each}
      <span class="lock" data-lock data-state="seen"><svg viewBox="0 0 64 64"><path class="corners" d="M10 20V10h10M44 10h10v10M54 44v10H44M20 54H10V44" /><circle cx="32" cy="32" r="27" pathLength="100" /></svg></span>
      <span class="gate-arrow" data-gate><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
    </div>
  {/if}

  {#if hud.phase !== "nogl"}
    <div class="touchpad" role="presentation" onpointerdown={stickDown} onpointermove={stickMove} onpointerup={stickUp} onpointercancel={stickUp} class:on={hud.phase === "race" && hud.hand === "touch" && !hud.paused}>
      {#if stick}<span class="stick" style:left="{stick.x}px" style:top="{stick.y}px"><i style:transform="translate({stick.dx}px, {stick.dy}px)"></i></span>{/if}
    </div>
  {/if}

  <!-- a click must not leave focus behind, or the next Space would press the button again -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="bar" onmousedown={(e) => e.preventDefault()}>
    <button class="round leave" aria-label={t("jet.leave")} onclick={onexit}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
    <span class="grow"></span>
    <button class="round sound" aria-label={t(sound ? "jet.soundOn" : "jet.soundOff")} aria-pressed={sound} onclick={toggle}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
        {#if sound}<path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a8 8 0 010 11" />{:else}<path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />{/if}
      </svg>
    </button>
    {#if flying && !hud.paused}
      <button class="round camera" aria-label={t("jet.k.camera")} onclick={() => game?.view()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.4" /></svg>
      </button>
      <button class="round pause-btn" aria-label={t("jet.pause")} onclick={() => game?.pause()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>
      </button>
    {/if}
  </div>

  {#if hud.phase === "nogl"}
    <section class="center"><div class="card"><h2>{t("jet.name")}</h2><p>{t("jet.nogl")}</p><button class="menu primary" onclick={onexit}>{t("jet.leave")}</button></div></section>
  {:else if hud.phase === "load"}
    <section class="loading" role="status">
      <h1>{t("jet.name")}</h1>
      <p>{courseName(hud.course)}</p>
      <i><b style:width="{hud.progress}%"></b></i>
    </section>
  {:else if hud.phase === "title"}
    <section class="title" data-nav>
      {#if help}
        <div class="card">
          <p class="label">{t("jet.controls")}</p>
          <dl class="keys">{#each keysFor as [what, k] (what)}<div><dt>{t(what)}</dt><dd>{@render sign(k)}</dd></div>{/each}</dl>
          <p class="small">{t("jet.tipBoost")}</p>
          <button class="menu primary" onclick={() => (help = false)}>{t("play.back")}</button>
        </div>
      {:else if setup}
        <div class="card">
          <p class="label">{t("jet.options")}</p>
          <button class="switch" aria-pressed={hud.assist} onclick={() => game?.options({ assist: !hud.assist })}><span><b>{t("jet.assist")}</b><small>{t("jet.assistNote")}</small></span><i></i></button>
          <button class="switch" aria-pressed={hud.invert} onclick={() => game?.options({ invert: !hud.invert })}><span><b>{t("jet.invert")}</b></span><i></i></button>
          {#if hud.hand === "touch"}<button class="switch" aria-pressed={tilting} onclick={tilt}><span><b>{t("jet.tilt")}</b></span><i></i></button>{/if}
          <p class="small">{t("jet.quality")}</p>
          <div class="seg" use:segDrag data-ui role="group">
            {#each ["auto", "low", "medium", "high"] as q (q)}<button aria-pressed={hud.quality === q} onclick={() => game?.options({ quality: q as Quality })}>{t("jet.q." + q)}</button>{/each}
          </div>
          <button class="menu primary" onclick={() => (setup = false)}>{t("play.back")}</button>
        </div>
      {:else}
        <header>
          <h1>{t("jet.name")}</h1>
          <p class="lead">{t("jet.hint")}</p>
        </header>
        <div class="panel">
          {#if hud.target}
            <p class="friend">{t("jet.beat", { time: clock(hud.target) })}</p>
          {:else}
            <div class="courses" role="group" aria-label={t("jet.courses")}>
              {#each [0, 1, 2] as c (c)}
                <button aria-pressed={hud.course === c} disabled={hud.mode === "race" && c >= hud.open} onclick={() => game?.choose(c, hud.mode)}>
                  <span class="swatch" data-c={c}>{#if hud.mode === "race" && c >= hud.open}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11h10v8H7zM9 11V8.5a3 3 0 016 0V11" /></svg>{/if}</span>
                  <b>{courseName(c)}</b>
                </button>
              {/each}
            </div>
            <div class="seg" use:segDrag data-ui role="group">
              <button aria-pressed={hud.mode === "race"} onclick={() => game?.choose(Math.min(hud.course, hud.open - 1), "race")}>{t("jet.race")}</button>
              <button aria-pressed={hud.mode === "trial"} onclick={() => game?.choose(hud.course, "trial")}>{t("jet.trial")}</button>
            </div>
          {/if}
          <p class="note">{t(hud.target ? "jet.beatNote" : hud.mode === "race" ? "jet.raceNote" : "jet.trialNote")}</p>
          <button class="menu primary go" onclick={() => game?.start()}>{t("jet.start")}</button>
          <div class="row">
            <button class="menu" onclick={() => (help = true)}>{t("jet.controls")}</button>
            <button class="menu" onclick={() => (setup = true)}>{t("jet.options")}</button>
          </div>
          <p class="best">{#if hud.best}{t("jet.best")} <b>{clock(hud.best.time)}</b>{#if hud.mode === "race"} · {t("jet.place", { n: hud.best.place })}{/if}{:else}&nbsp;{/if}</p>
        </div>
      {/if}
    </section>
  {:else if hud.phase === "intro"}
    <section class="intro">
      <p class="chapter">{courseName(hud.course)}</p>
      {#if showKeys}<dl class="keys inline">{#each keysFor as [what, k] (what)}<div><dt>{t(what)}</dt><dd>{@render sign(k)}</dd></div>{/each}</dl>{/if}
      <button class="menu skipfly" onclick={() => game?.skip()}>{t("jet.skip")}</button>
    </section>
  {:else if hud.phase === "over"}
    <section class="center end" role="status" data-nav>
      <div class="card" data-ui={picking ? true : undefined}>
        {#if picking}
          <p class="label">{t("play.who")}</p>
          <div class="friends">{#each friends as f (f.id)}<button class="menu" onclick={() => send(f.id)}>{f.displayName}</button>{/each}</div>
          <p class="small">{t("play.notSent")}</p>
          <button class="menu" onclick={() => (picking = false)}>{t("play.back")}</button>
        {:else}
          {@const me = hud.rows.findIndex((r) => r.me) + 1}
          <p class="label" class:fresh={hud.won || hud.newBest}>{hud.unlocked ? t("jet.unlocked", { name: courseName(hud.unlocked) }) : hud.target ? t(hud.won ? "jet.beaten" : "jet.notBeaten") : hud.mode === "trial" ? t(hud.newBest ? "jet.newBest" : "jet.trial") : hud.won ? t("jet.won") : courseName(hud.course)}</p>
          <strong>{hud.mode === "race" ? t("jet.place", { n: me }) : clock(hud.time)}</strong>
          <dl class="stats">
            <div><dt>{t("jet.time")}</dt><dd>{clock(hud.time)}</dd></div>
            <div><dt>{t("jet.topSpeed")}</dt><dd>{n(hud.top)} km/h</dd></div>
            {#if hud.mode === "race"}<div><dt>{t("jet.kills")}</dt><dd>{n(hud.kills)}</dd></div>{/if}
          </dl>
          {#if hud.mode === "race"}
            <ol>{#each hud.rows as r, i (i)}<li class:me={r.me}><span>{i + 1}</span><b>{r.me ? t("jet.you") : r.name}</b><em>{clock(r.time)}</em></li>{/each}</ol>
          {/if}
          <div class="choices">
            {#if hud.unlocked}<button class="menu primary" onclick={() => { game?.choose(hud.unlocked, "race"); }}>{t("jet.next")}</button>{/if}
            <button class="menu again" class:primary={!hud.unlocked} onclick={() => game?.start()}>{t("jet.retry")}</button>
            {#if friends.length && hud.seed}<button class="menu challenge" onclick={() => (picking = true)}>{t("play.challenge")}</button>{/if}
            <button class="menu home" onclick={() => game?.menu()}>{t("jet.menu")}</button>
          </div>
        {/if}
      </div>
    </section>
  {/if}

  {#if hud.phase === "race" && !hud.paused}
    <div class="way" aria-hidden="true">{#each hud.others as o, i (i)}<i style:left="{o * 100}%"></i>{/each}<b style:left="{hud.way * 100}%"></b></div>
    <div class="status">
      {#if hud.of > 1}<p class="place"><strong>{hud.place}</strong><span>/ {hud.of}</span><em class="sr">{ordinal}</em></p>{/if}
      <p class="time">{clock(hud.time)}{#if hud.target}<small>{clock(hud.target)}</small>{/if}</p>
    </div>
    <p class="speed"><strong>{n(hud.speed)}</strong><span>km/h</span></p>
    <div class="gauges">
      <span class="gauge boost" class:hot={hud.boosting} aria-label={t("jet.k.boost")}><i style:width="{hud.boost * 100}%"></i></span>
      <span class="gauge hull" class:low={hud.hp < 40} aria-label={t("jet.hull")}><i style:width="{hud.hp}%"></i></span>
    </div>
    {#if hud.of > 1}
      <div class="stores">
        <span aria-label="{t('jet.k.missile')}: {hud.missiles}">{#each Array(4) as _, i (i)}<svg viewBox="0 0 10 24" class:spent={i >= hud.missiles} aria-hidden="true"><path d="M5 2c2 2 2 4 2 6v9l2 4H1l2-4V8c0-2 0-4 2-6z" /></svg>{/each}</span>
        <span aria-label="{t('jet.k.flare')}: {hud.flares}">{#each Array(4) as _, i (i)}<i class:spent={i >= hud.flares}></i>{/each}</span>
      </div>
    {/if}
    <span class="sight" aria-hidden="true"></span>
    <div class="alerts" role="status">
      {#if hud.incoming}<p class="alert danger">{t("jet.incoming")}</p>{:else if hud.warn}<p class="alert">{t("jet.pullUp")}</p>{:else if hud.locked}<p class="alert soft">{t("jet.locked")}</p>{/if}
      {#if hud.word}{#key hud.nth}<p class="word" class:bad={hud.word !== "kill"}>{t("jet.say." + hud.word, { name: hud.who })}</p>{/key}{/if}
    </div>
  {/if}
  {#if hud.count && !hud.paused}{#key hud.count}<p class="countdown" aria-live="assertive">{hud.count === "go" ? t("jet.go") : hud.count}</p>{/key}{/if}

  {#if hud.phase === "race" && !hud.paused && hud.hand === "touch"}
    <div class="buttons">
      <button class="tb brake" aria-label={t("jet.k.brake")} {...hold("brake")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg></button>
      <button class="tb flare" aria-label={t("jet.k.flare")} {...hold("flare")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v4M12 16v4M4 12h4M16 12h4M6.5 6.5l2.6 2.6M14.9 14.9l2.6 2.6M17.5 6.5l-2.6 2.6M9.1 14.9l-2.6 2.6" /></svg></button>
      <button class="tb missile" aria-label={t("jet.k.missile")} class:ready={hud.locked} {...hold("missile")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c2 2 2.4 4 2.4 6v7l2.6 4H7l2.6-4V9c0-2 .4-4 2.4-6z" /></svg></button>
      <button class="tb boost" aria-label={t("jet.k.boost")} {...hold("boost")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l7-7 7 7M5 19l7-7 7 7" /></svg></button>
      <button class="tb fire" aria-label={t("jet.k.fire")} {...hold("fire")}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /><path d="M12 2v6M12 16v6M2 12h6M16 12h6" /></svg></button>
    </div>
  {/if}

  {#if hud.paused}
    <section class="center pause" data-nav>
      <div class="card">
        <h2>{t("jet.paused")}</h2>
        <button class="menu primary resume" onclick={() => game?.resume()}>{t("jet.resume")}</button>
        <button class="menu" onclick={() => game?.start()}>{t("jet.retry")}</button>
        <button class="menu" onclick={() => game?.menu()}>{t("jet.menu")}</button>
      </div>
    </section>
  {/if}
</div>

<style>
  .jet { position: fixed; inset: 0; z-index: 20; overflow: hidden; outline: none; background: #05070d; color: #f3f5f9; font-family: var(--font, system-ui), sans-serif; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; font-variant-numeric: tabular-nums; --glass: rgba(10, 15, 28, 0.46); --line: rgba(255, 255, 255, 0.14); }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  button { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; -webkit-tap-highlight-color: transparent; }
  button:focus-visible { outline: 2px solid #cfe0ff; outline-offset: 2px; }
  button:disabled { cursor: default; opacity: 0.45; }
  h1, h2, p, dl, ol { margin: 0; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

  .bar { position: absolute; z-index: 6; top: max(12px, env(safe-area-inset-top)); left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right)); display: flex; gap: 8px; pointer-events: none; }
  .bar button { pointer-events: auto; }
  .grow { flex: 1; }
  .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--glass); border: 1px solid var(--line); backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4); }
  .round svg { width: 21px; height: 21px; }

  .card, .panel { background: var(--glass); border: 1px solid var(--line); border-radius: 22px; backdrop-filter: blur(22px) saturate(1.45); -webkit-backdrop-filter: blur(22px) saturate(1.45); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 18px 50px rgba(0, 0, 0, 0.32); }
  .menu { min-height: 44px; padding: 0 20px; border-radius: 14px; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line); font-size: 15px; }
  .menu:hover { background: rgba(255, 255, 255, 0.14); }
  .menu.primary { background: #f3f5f9; color: #0b1020; font-weight: 600; border-color: transparent; }
  .label { font-size: 13px; letter-spacing: 0.04em; opacity: 0.75; }
  .label.fresh { color: #ffd8a0; opacity: 1; }
  .small, .note { font-size: 13px; line-height: 1.45; opacity: 0.72; }

  .loading { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 12px; text-align: center; background: radial-gradient(120% 90% at 50% 110%, #2a1c22, #05070d 70%); }
  .loading i { width: min(260px, 60vw); height: 2px; background: rgba(255, 255, 255, 0.16); border-radius: 2px; overflow: hidden; }
  .loading b { display: block; height: 100%; background: #ffd8a0; }
  .loading p { font-size: 14px; opacity: 0.7; }
  h1 { font-size: clamp(46px, 7.5vw, 104px); font-weight: 200; letter-spacing: 0.01em; line-height: 1; }
  h2 { font-size: 24px; font-weight: 500; }

  .title { position: absolute; inset: 0; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding: 72px max(28px, env(safe-area-inset-right)) max(28px, env(safe-area-inset-bottom)) max(28px, env(safe-area-inset-left)); pointer-events: none; overflow-y: auto; }
  .title > * { pointer-events: auto; }
  header { text-shadow: 0 2px 24px rgba(0, 0, 0, 0.55); }
  .lead { margin-top: 10px; font-size: clamp(15px, 1.5vw, 19px); opacity: 0.9; max-width: 34ch; }
  .panel { width: min(400px, 100%); padding: 18px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; flex: none; box-sizing: border-box; }
  .title > .card { margin: auto; width: min(420px, 100%); padding: 20px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; box-sizing: border-box; }
  .courses { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .courses button, .row button { min-width: 0; overflow-wrap: anywhere; }
  .courses button { padding: 5px; border-radius: 14px; border: 1px solid transparent; display: grid; gap: 6px; justify-items: center; font-size: 12px; }
  .courses button[aria-pressed="true"] { border-color: rgba(255, 255, 255, 0.55); background: rgba(255, 255, 255, 0.08); }
  .courses b { font-weight: 500; text-align: center; line-height: 1.2; }
  .swatch { width: 100%; aspect-ratio: 16 / 9; border-radius: 9px; display: grid; place-items: center; }
  .swatch svg { width: 20px; height: 20px; }
  .swatch[data-c="0"] { background: linear-gradient(178deg, #2b4a85 5%, #f0a266 55%, #3a2c33 58%, #15242f); }
  .swatch[data-c="1"] { background: linear-gradient(178deg, #232b36 5%, #7d8a99 55%, #222a31 58%, #0d151b); }
  .swatch[data-c="2"] { background: radial-gradient(circle at 70% 28%, #e8eeff 0 3px, rgba(232, 238, 255, 0.2) 5px, transparent 12px), linear-gradient(178deg, #050a1c 5%, #223a6a 55%, #0a1122 58%, #04070f); }
  .seg { display: flex; padding: 3px; gap: 2px; border-radius: 14px; background: rgba(0, 0, 0, 0.26); }
  .seg button { flex: 1; min-width: 0; min-height: 38px; border-radius: 11px; font-size: 14px; padding: 0 8px; }
  .seg button[aria-pressed="true"] { background: rgba(255, 255, 255, 0.16); }
  .row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .go { min-height: 50px; font-size: 17px; }
  .best { font-size: 13px; opacity: 0.8; text-align: center; min-height: 1.2em; }
  .friend { font-size: 17px; color: #ffd8a0; }
  .switch { display: flex; align-items: center; justify-content: space-between; gap: 14px; text-align: left; padding: 6px 2px; min-height: 44px; }
  .switch b { display: block; font-weight: 500; font-size: 15px; }
  .switch small { display: block; font-size: 12px; opacity: 0.65; margin-top: 2px; }
  .switch i { flex: none; width: 40px; height: 24px; border-radius: 12px; background: rgba(255, 255, 255, 0.18); position: relative; }
  .switch i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: translate 0.2s; }
  .switch[aria-pressed="true"] i { background: #4a8cf7; }
  .switch[aria-pressed="true"] i::after { translate: 16px 0; }

  .keys { display: grid; gap: 7px; }
  .keys div { display: flex; justify-content: space-between; gap: 14px; align-items: center; font-size: 14px; }
  .keys dd { margin: 0; }
  kbd { font: inherit; font-size: 12px; padding: 3px 9px; border-radius: 7px; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.1); white-space: nowrap; }
  .pad-sign { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.1); font-size: 12px; }
  .pad-sign svg { width: 18px; height: 18px; }

  .intro { position: absolute; left: 0; right: 0; bottom: max(24px, env(safe-area-inset-bottom)); display: grid; justify-items: center; gap: 14px; padding: 0 16px; pointer-events: none; }
  .intro .chapter { font-size: clamp(26px, 4vw, 44px); font-weight: 200; text-shadow: 0 2px 20px rgba(0, 0, 0, 0.6); }
  .keys.inline { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 18px; max-width: 760px; padding: 10px 18px; border-radius: 16px; background: var(--glass); border: 1px solid var(--line); }
  .keys.inline div { gap: 8px; font-size: 13px; }
  .skipfly { pointer-events: auto; }

  .center { position: absolute; inset: 0; z-index: 5; display: flex; padding: 68px 16px 20px; overflow-y: auto; }
  .center > .card { margin: auto; width: min(400px, 100%); padding: 22px; display: grid; gap: 12px; text-align: center; }
  .end strong { font-size: clamp(46px, 8vw, 64px); font-weight: 200; line-height: 1; }
  .stats { display: flex; justify-content: space-around; gap: 8px; }
  .stats dt { font-size: 12px; opacity: 0.65; }
  .stats dd { margin: 2px 0 0; font-size: 17px; }
  ol { list-style: none; padding: 0; display: grid; gap: 2px; text-align: left; font-size: 14px; }
  li { display: grid; grid-template-columns: 24px 1fr auto; gap: 8px; padding: 4px 10px; border-radius: 9px; }
  li b { font-weight: 500; }
  li em { font-style: normal; opacity: 0.75; }
  li.me { background: rgba(255, 255, 255, 0.13); }
  .choices { display: flex; flex-wrap: wrap; gap: 8px; }
  .choices .menu { flex: 1 1 130px; }
  .friends { display: grid; gap: 8px; max-height: 40vh; overflow-y: auto; }

  .way { position: absolute; top: max(5px, env(safe-area-inset-top)); left: 50%; translate: -50% 0; width: min(360px, 40vw); height: 2px; background: rgba(255, 255, 255, 0.28); pointer-events: none; }
  .way i, .way b { position: absolute; top: -2px; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: rgba(255, 255, 255, 0.55); }
  .way b { top: -3px; width: 8px; height: 8px; margin-left: -4px; background: #ffd8a0; }
  .status { position: absolute; top: max(16px, env(safe-area-inset-top)); left: 0; right: 0; display: flex; justify-content: center; align-items: baseline; gap: 22px; pointer-events: none; text-shadow: 0 1px 10px rgba(0, 0, 0, 0.6); }
  .place strong { font-size: 34px; font-weight: 300; }
  .place span { font-size: 14px; opacity: 0.75; margin-left: 3px; }
  .time { font-size: 18px; }
  .time small { margin-left: 8px; font-size: 13px; color: #ffd8a0; }
  .speed { position: absolute; left: max(22px, env(safe-area-inset-left)); bottom: max(20px, env(safe-area-inset-bottom)); pointer-events: none; text-shadow: 0 1px 10px rgba(0, 0, 0, 0.6); }
  .speed strong { font-size: clamp(28px, 3.6vw, 46px); font-weight: 200; }
  .speed span { font-size: 12px; opacity: 0.7; margin-left: 5px; }
  .gauges { position: absolute; left: 50%; translate: -50% 0; bottom: max(22px, env(safe-area-inset-bottom)); width: min(280px, 34vw); display: grid; gap: 6px; pointer-events: none; }
  .gauge { display: block; height: 5px; border-radius: 3px; background: rgba(8, 12, 22, 0.5); overflow: hidden; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12); }
  .gauge i { display: block; height: 100%; background: #8fd0ff; }
  .gauge.hot i { background: #ffc27a; }
  .gauge.hull { height: 3px; }
  .gauge.hull i { background: rgba(255, 255, 255, 0.85); }
  .gauge.low i { background: #ff7b66; }
  .stores { position: absolute; right: max(22px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom)); display: grid; justify-items: end; gap: 7px; pointer-events: none; }
  .stores span { display: flex; gap: 5px; }
  .stores svg { width: 9px; height: 22px; fill: currentColor; stroke-width: 0.5; }
  .stores i { width: 7px; height: 7px; border-radius: 50%; background: #ffd8a0; }
  .stores .spent { opacity: 0.22; }
  .sight { position: absolute; left: 50%; top: 46%; width: 4px; height: 4px; margin: -2px; border-radius: 50%; background: rgba(255, 255, 255, 0.7); box-shadow: 0 0 0 9px transparent, 0 0 6px rgba(0, 0, 0, 0.6); pointer-events: none; }

  .world { position: absolute; inset: 0; pointer-events: none; }
  .mark, .lock, .gate-arrow { position: absolute; left: 0; top: 0; opacity: 0; }
  .mark i { position: absolute; width: 7px; height: 7px; margin: -3.5px; rotate: 45deg; border: 1px solid rgba(255, 255, 255, 0.85); box-shadow: 0 0 4px rgba(0, 0, 0, 0.7); }
  .mark b { position: absolute; bottom: 8px; translate: -50% 0; font-size: 10px; font-weight: 500; opacity: 0.8; text-shadow: 0 0 6px #000; }
  .lock svg { position: absolute; width: 64px; height: 64px; margin: -32px; filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.8)); }
  .lock circle { stroke-dasharray: calc(var(--lock, 0) * 100) 100; rotate: -90deg; transform-origin: center; }
  .lock[data-state="seen"] .corners { opacity: 0.5; }
  .lock[data-state="locked"] { color: #ff8a70; }
  .gate-arrow svg { position: absolute; width: 34px; height: 34px; margin: -17px; filter: drop-shadow(0 0 5px rgba(0, 0, 0, 0.8)); color: #bfe4ff; }
  .gate-arrow[data-side="left"] svg { rotate: 180deg; }

  .alerts { position: absolute; left: 0; right: 0; top: 19%; display: grid; justify-items: center; gap: 8px; pointer-events: none; text-shadow: 0 1px 12px rgba(0, 0, 0, 0.75); }
  .alert { font-size: 15px; font-weight: 600; letter-spacing: 0.06em; color: #ffd8a0; padding: 5px 14px; border-radius: 10px; background: rgba(10, 14, 24, 0.45); border: 1px solid currentColor; }
  .alert.danger { color: #ff9a85; }
  .alert.soft { color: #fff; border-color: var(--line); font-weight: 500; }
  .word { font-size: 20px; font-weight: 300; animation: word 1.8s both; }
  .word.bad { color: #ffd0c2; }
  @keyframes word { 0% { opacity: 0; translate: 0 8px; } 12%, 80% { opacity: 1; translate: 0; } 100% { opacity: 0; } }
  .countdown { position: absolute; left: 0; right: 0; top: 28%; text-align: center; font-size: clamp(64px, 12vw, 140px); font-weight: 100; pointer-events: none; text-shadow: 0 4px 30px rgba(0, 0, 0, 0.5); animation: count 1s both; }
  @keyframes count { 0% { opacity: 0; scale: 1.25; } 20% { opacity: 1; scale: 1; } 75% { opacity: 1; } 100% { opacity: 0; } }

  .touchpad { position: absolute; top: 70px; bottom: 0; left: 0; width: 55%; display: none; }
  .touchpad.on { display: block; }
  .stick { position: fixed; width: 112px; height: 112px; margin: -56px; border-radius: 50%; border: 1px solid var(--line); background: rgba(10, 15, 28, 0.25); pointer-events: none; }
  .stick i { position: absolute; left: 32px; top: 32px; width: 46px; height: 46px; border-radius: 50%; background: rgba(255, 255, 255, 0.32); }
  .buttons { position: absolute; right: max(14px, env(safe-area-inset-right)); bottom: max(58px, env(safe-area-inset-bottom)); width: 190px; height: 190px; }
  .tb { position: absolute; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; background: var(--glass); border: 1px solid var(--line); touch-action: none; }
  .tb svg { width: 26px; height: 26px; }
  .tb:active { background: rgba(255, 255, 255, 0.26); }
  .tb.fire { right: 0; bottom: 0; width: 84px; height: 84px; }
  .tb.boost { right: 96px; bottom: 4px; width: 68px; height: 68px; }
  .tb.missile { right: 8px; bottom: 100px; }
  .tb.flare { right: 82px; bottom: 86px; width: 50px; height: 50px; }
  .tb.brake { right: 140px; bottom: 80px; width: 46px; height: 46px; }
  .tb.ready { border-color: #ff8a70; color: #ff8a70; }
  /* with fingers the lower corners belong to the thumbs */
  [data-hand="touch"] .speed { left: auto; right: max(18px, env(safe-area-inset-right)); bottom: auto; top: 68px; }
  [data-hand="touch"] .stores { right: auto; left: max(16px, env(safe-area-inset-left)); bottom: auto; top: 72px; justify-items: start; }
  [data-hand="touch"] .gauges { bottom: max(14px, env(safe-area-inset-bottom)); width: min(240px, 56vw); }

  @media (orientation: portrait), (max-width: 760px) {
    .title { flex-direction: column; align-items: stretch; justify-content: flex-end; padding-left: 14px; padding-right: 14px; padding-bottom: max(14px, env(safe-area-inset-bottom)); }
    header { margin-top: auto; }
    .panel { width: 100%; max-width: 440px; align-self: center; }
    .way { top: 66px; width: 60vw; }
    .status { top: 76px; }
    [data-hand="touch"] .speed, [data-hand="touch"] .stores { top: 122px; }
  }
  @media (max-height: 520px) and (orientation: landscape) {
    .title { flex-direction: row; align-items: center; padding-top: 60px; padding-bottom: 8px; }
    header { align-self: flex-end; }
    .panel { gap: 7px; padding: 12px; width: min(360px, 52vw); max-height: 100%; overflow-y: auto; }
    .swatch { aspect-ratio: 3 / 1; }
    .panel .note { display: none; }
    .panel .go { min-height: 42px; }
    h1 { font-size: 52px; }
    .buttons { bottom: max(14px, env(safe-area-inset-bottom)); scale: 0.88; transform-origin: bottom right; }
    .alerts { top: 24%; }
  }
  @media (min-width: 2000px) {
    .panel { zoom: 1.25; }
    .status, .speed, .gauges, .stores { zoom: 1.35; }
  }
  @media (prefers-reduced-motion: reduce) { .word, .countdown { animation: none; } .switch i::after { transition: none; } }
</style>
