<script lang="ts">
  import { addressHeld } from "../route.svelte";
  // The one place where an egg film is shown: over a dimmed pane of glass, black laid away by "screen".
  // Tap, Escape or Back skips it; afterwards nothing of it is left on the page.
  import { filmUrl, stillUrl, type Film } from "./films";
  import { playing, started, stopFilm } from "./play.svelte";

  let { base = "/eggs/", blocked = () => false, skipLabel = "Skip" }: { base?: string; blocked?: () => boolean; skipLabel?: string } = $props();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // the film's name is only read so that a new one gets a new stage
  const stage = (node: HTMLElement, _film: Film) => ({ destroy: stageOf(node, blocked, still) });
</script>

{#if playing.film}
  {#key playing.run}
    <div class="egg" class:bare={playing.bare} use:stage={playing.film}>
      <div class="shade" aria-hidden="true"></div>
      {#if still}
        <img class="light" src={stillUrl(playing.film, base)} alt="" onerror={stopFilm} />
      {:else}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video class="light" data-src={filmUrl(playing.film, base)} muted playsinline disableremoteplayback preload="auto" onplaying={started} onended={stopFilm} onerror={stopFilm}></video>
      {/if}
      {#if playing.text}<p role="status">{playing.text}</p>{/if}
      <button type="button" class="skip-film" aria-label={skipLabel}></button>
    </div>
  {/key}
{/if}

<script lang="ts" module>
  import { stopFilm as stop } from "./play.svelte";

  /** everything that only lasts while a film is up */
  function stageOf(node: HTMLElement, blocked: () => boolean, still: boolean) {
    const born = performance.now(), video = node.querySelector("video"), at = location.href;
    let gone = false;
    // Only a tap that began on the film skips it: the finger that was holding a stone when the film opened
    // still ends in a click here on some phones. A click from the keyboard has detail 0.
    let pressed = false;
    const press = () => { pressed = true; };
    const skip = (e: MouseEvent) => { if ((pressed || e.detail === 0) && performance.now() - born > 350) stop(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(); } };
    const back = () => { gone = true; stop(); };
    const hidden = () => { if (document.hidden) stop(); };
    node.addEventListener("pointerdown", press);
    node.addEventListener("click", skip);
    addEventListener("keydown", key, true);
    addEventListener("popstate", back);
    addEventListener("hashchange", stop);
    document.addEventListener("visibilitychange", hidden);
    // one step of history, so that Back closes the film instead of leaving the page
    if (!addressHeld()) history.pushState({ ...history.state, egg: true }, "");
    // a call that comes in, or a lock that takes hold, ends it at once
    const watch = setInterval(() => { if (blocked()) stop(); }, 250);
    // Fetched whole and played from memory: iPhones ask for a film in pieces (Range), which not every
    // way of serving static files answers. Where fetching is forbidden (the demo) the address is used.
    let blob = "";
    if (video) {
      const url = video.dataset.src!;
      const begin = (src: string) => {
        if (!video.isConnected) return;
        video.src = src;
        video.muted = true;
        // a phone that saves power refuses to start a film: show its first picture for a moment
        video.play().catch(() => setTimeout(() => { if (video.isConnected) stop(); }, 2000));
      };
      fetch(url)
        .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
        .then((data) => { if (video.isConnected) begin((blob = URL.createObjectURL(data))); })
        .catch(() => begin(url));
    }
    // a film that does not arrive must not leave the page dimmed
    const late = setTimeout(() => { if (video && video.readyState < 3) stop(); }, 6000);
    const end = setTimeout(stop, still ? 3200 : 12000);
    return () => {
      clearInterval(watch); clearTimeout(late); clearTimeout(end);
      node.removeEventListener("pointerdown", press);
      node.removeEventListener("click", skip);
      removeEventListener("keydown", key, true);
      removeEventListener("popstate", back);
      removeEventListener("hashchange", stop);
      document.removeEventListener("visibilitychange", hidden);
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
      if (blob) URL.revokeObjectURL(blob);
      if (!gone && history.state?.egg && location.href === at) history.back();
    };
  }
</script>

<style>
  .egg { visibility: visible; position: fixed; inset: 0; z-index: 1000; animation: in 0.28s ease-out both; }
  .shade { position: absolute; inset: 0; background: rgba(3, 4, 10, 0.88); -webkit-backdrop-filter: blur(16px) saturate(1.2); backdrop-filter: blur(16px) saturate(1.2); }
  /* over the breaking page the film only adds light: the whole stage must blend, not just the video */
  .bare { mix-blend-mode: screen; }
  .bare .shade { display: none; }
  .light { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; mix-blend-mode: screen; pointer-events: none; }
  p { position: absolute; left: 24px; right: 24px; bottom: calc(10vh + env(safe-area-inset-bottom)); margin: 0; text-align: center; color: #f2f4ff; font-size: clamp(1.25rem, 4.5vw, 2rem); font-weight: 600; letter-spacing: 0.01em; text-shadow: 0 2px 20px rgba(0, 0, 0, 0.9); animation: rise 1.2s 0.8s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
  .skip-film { position: absolute; inset: 0; width: 100%; height: 100%; background: none; border: 0; padding: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  @keyframes in { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(10px); } }
  @media (prefers-reduced-motion: reduce) { .egg, p { animation: none; } }
</style>
