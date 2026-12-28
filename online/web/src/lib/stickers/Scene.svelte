<!-- One animated scene: layers on top of each other, each moved by the browser's own animation. It plays a few rounds
     when it comes into view and then rests; focus or a press plays it again. Nothing moves while the window is
     hidden or behind another one, and less motion asked for means it stands still (first frame). -->
<script lang="ts" module>
  // Each layer's drawing (a constant from scenes.ts) is read once as SVG and then only copied: no text ever
  // reaches the page as HTML.
  const drawn = new Map<string, Node[]>();
  function parts(svg: string): Node[] {
    let kept = drawn.get(svg);
    if (!kept) drawn.set(svg, (kept = [...new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, "image/svg+xml").documentElement.childNodes]));
    return kept.map((n) => document.importNode(n, true));
  }
</script>

<script lang="ts">
  import { SCENES, type Key, type Layer } from "./scenes";
  import { calm } from "../ui.svelte";

  let { id }: { id: keyof typeof SCENES } = $props();
  const scene = $derived(SCENES[id] as { dur: number; layers: Layer[] });
  // shifting a layer by a percentage of itself is the same as that many drawing units
  const frame = ([at, x = 0, y = 0, turn = 0, sx = 1, sy = sx, opacity = 1]: Key): Keyframe =>
    ({ offset: at, transform: `translate(${x / 1.2}%,${y / 1.2}%) rotate(${turn}deg) scale(${sx},${sy})`, opacity, easing: "ease-in-out" });

  const ROUNDS = 3;

  function play(node: HTMLElement) {
    const { dur, layers } = scene;
    layers.forEach(([svg], i) => node.children[i]!.replaceChildren(...parts(svg)));
    // at rest: the pose the loop starts with, for every part (a layer that starts unseen stays unseen)
    layers.forEach(([, keys], i) => {
      if (!keys) return;
      const { transform, opacity } = frame(keys[0]);
      Object.assign((node.children[i] as SVGElement).style, { transform, opacity });
    });
    if (calm() || !node.animate) return;
    let moving: Animation[] = [];
    let seen = false, away = document.hidden, due = false;
    const stop = () => { moving.forEach((a) => a.cancel()); moving = []; };
    const start = () => {
      stop();
      due = away;
      if (away) return;
      moving = layers.flatMap(([, keys, , phase = 0], i) => (keys
        ? [(node.children[i] as SVGElement).animate(keys.map(frame), { duration: dur * 1000, delay: -phase * dur * 1000, iterations: ROUNDS })]
        : []));
    };
    const enter = (on: boolean) => {
      if (on === seen) return;
      seen = on;
      if (on) start();
      else stop();
    };
    const watch = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver((e) => enter(e.at(-1)!.isIntersecting));
    if (watch) watch.observe(node);
    else enter(true);
    const leave = () => {
      away = true;
      moving.forEach((a) => { if (a.playState === "running") a.pause(); });
    };
    const back = () => {
      away = document.hidden;
      if (away || !seen) return;
      if (due) start();
      // only what was stopped half-way goes on; what has finished stays at rest
      else moving.forEach((a) => { if (a.playState === "paused") a.play(); });
    };
    const shown = () => (document.hidden ? leave() : back());
    const again = () => { if (seen) start(); };
    const button = node.closest("button, [tabindex]");
    button?.addEventListener("focus", again);
    button?.addEventListener("click", again);
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    return {
      destroy() {
        watch?.disconnect();
        stop();
        button?.removeEventListener("focus", again);
        button?.removeEventListener("click", again);
        document.removeEventListener("visibilitychange", shown);
        window.removeEventListener("blur", leave);
        window.removeEventListener("focus", back);
      },
    };
  }
</script>

{#key id}
  <span class="scene" use:play>
    {#each scene?.layers ?? [] as [, , origin], i (i)}
      <svg viewBox="0 0 120 120" style:transform-origin={origin ? `${origin[0] / 1.2}% ${origin[1] / 1.2}%` : null}></svg>
    {/each}
  </span>
{/key}

<style>
  .scene, svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .scene :global(*) { stroke-linejoin: round; stroke-linecap: round; }
  .scene :global(.st) { fill: #171922; stroke: var(--c); stroke-width: 2.5; }
  .scene :global(.st.soft) { stroke-width: 1.6; }
  .scene :global(.ft) { fill: none; stroke: var(--c); stroke-width: 1.2; opacity: 0.45; }
  .scene :global(.ln) { fill: none; stroke: var(--c); stroke-width: 2.5; }
  .scene :global(.ln.thin) { stroke-width: 2; }
  .scene :global(.ln.thick) { stroke-width: 4; }
  .scene :global(.ln.soft) { opacity: 0.65; }
  .scene :global(.fc) { fill: none; stroke: #fff; stroke-width: 3.5; }
  .scene :global(.d) { fill: var(--c); }
  .scene :global(.d.soft) { opacity: 0.7; }
  .scene :global(.w) { fill: #fff; }
  .scene :global(.k) { fill: #171922; }
  .scene :global(.faint) { opacity: 0.28; }
</style>
