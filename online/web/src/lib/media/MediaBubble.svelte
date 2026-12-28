<!-- The pictures of one message: one large, or an album as a small grid. A file that is not here yet shows its
     tiny preview and says what it waits for. `states` and `urls` are filled by the wiring (media.svelte.ts). -->
<script lang="ts">
  import MIcon from "./MIcon.svelte";
  import { mt, fileSize } from "./medialang";
  import { paintPreview } from "./prepare";
  import type { MediaItem, Preview } from "./types";
  import type { Progress } from "./transfer";

  let { items, mine, name, states, urls, onopen, onload, onpause, oncancel }: {
    items: MediaItem[]; mine: boolean; name: string;
    states: Record<string, Progress | undefined>; urls: Record<string, string | undefined>;
    onopen: (i: number) => void; onload: (item: MediaItem) => void; onpause: (item: MediaItem) => void; oncancel: (item: MediaItem) => void;
  } = $props();

  const painted = (c: HTMLCanvasElement, p: Preview) => { paintPreview(c, p); };
  const ratio = (m: MediaItem) => Math.min(1.9, Math.max(0.62, m.w / m.h));

  function label(p: Progress | undefined): string {
    if (!p) return "";
    if (p.phase === "waiting") return mt(mine ? "media.waiting" : "media.waitingIn", { name });
    if (p.phase === "no_direct") return mt("media.noDirect");
    if (p.phase === "loading") return `${Math.floor((p.got / p.size) * 100)} %`;
    return p.phase === "done" ? "" : mt("media." + p.phase);
  }
  const moving = (p?: Progress) => p?.phase === "loading" || p?.phase === "connecting";
</script>

<div class="media" class:album={items.length > 1} class:mine style:--n={Math.min(items.length, 3)}>
  {#each items as item, i (item.id)}
    {@const p = states[item.id]}
    {@const url = urls[item.id]}
    {@const kind = mt("media." + item.kind)}
    <div class="mtile" style:aspect-ratio={items.length > 1 ? "1" : String(ratio(item))} >
      {#if url && item.kind === "video"}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={url} controls playsinline preload="metadata"></video>
        <button class="corner" aria-label={mt("media.open", { kind })} onclick={() => onopen(i)}><MIcon name="share" /></button>
      {:else if url}
        <button class="fill" aria-label={mt("media.open", { kind })} onclick={() => onopen(i)}>
          <img src={url} alt={kind} loading="lazy" decoding="async" />
        </button>
      {:else}
        {#if item.preview}<canvas use:painted={item.preview} aria-hidden="true"></canvas>{/if}
        <div class="over">
          {#if moving(p)}
            <button class="ring" style:--p={p!.phase === "loading" ? p!.got / p!.size : 0.06} class:spin={p!.phase === "connecting"} aria-label={mt("media.pause")} onclick={() => onpause(item)}><MIcon name="pause" /></button>
          {:else if p?.phase === "paused"}
            <div class="two">
              <button class="ring" style:--p={p.got / p.size} aria-label={mt("media.resume")} onclick={() => onload(item)}><MIcon name="down" /></button>
              {#if p.got}<button class="ring" style:--p={0} aria-label={mt("media.cancel")} onclick={() => oncancel(item)}><MIcon name="x" /></button>{/if}
            </div>
          {:else if p?.phase !== "done"}
            <button class="pill" aria-label={mt(p?.phase === "broken" || p?.phase === "full" ? "media.retry" : "media.load", { size: fileSize(item.size) }) + " " + kind} onclick={() => onload(item)}>
              <MIcon name={p?.phase === "broken" || p?.phase === "full" ? "replay" : "down"} />{#if items.length === 1}{fileSize(item.size)}{/if}
            </button>
          {/if}
          {#if label(p) && (items.length === 1 || i === 0)}<p class="say" role="status">{label(p)}</p>{/if}
          {#if p?.phase === "done"}<p class="say">{mt("media.gone")}</p>{/if}
        </div>
      {/if}
      {#if item.kind === "gif" && url}<span class="badge">GIF</span>{/if}
    </div>
  {/each}
</div>

<style>
  .media { display: grid; gap: 3px; width: min(300px, 72vw); border-radius: 20px; overflow: hidden; }
  .media.album { grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
  .media.album:has(.mtile:nth-child(4):last-child) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mtile { position: relative; min-width: 0; background: var(--panel-2); overflow: hidden; }
  canvas, img, video, .fill { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  video { object-fit: contain; background: #000; }
  canvas { filter: blur(10px); transform: scale(1.12); }
  .fill { display: block; padding: 0; }
  .fill:focus-visible { outline-offset: -3px; }
  .over { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 8px; background: rgba(0, 0, 0, 0.28); }
  .two { display: flex; gap: 10px; }
  .ring { position: relative; width: 48px; height: 48px; flex: none; border-radius: 50%; display: grid; place-items: center; color: #fff; background: rgba(0, 0, 0, 0.55); }
  .ring::before { content: ""; position: absolute; inset: 2px; border-radius: 50%; padding: 3px; background: conic-gradient(var(--accent) calc(var(--p) * 360deg), rgba(255, 255, 255, 0.22) 0); -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); mask-composite: exclude; }
  .ring.spin::before { animation: turn 1.1s linear infinite; }
  @keyframes turn { to { transform: rotate(360deg); } }
  .pill { display: flex; align-items: center; gap: 8px; min-width: 44px; min-height: 44px; justify-content: center; padding: 0 14px; border-radius: var(--r-full); color: #fff; background: rgba(0, 0, 0, 0.6); font-size: 0.85rem; }
  .say { max-width: 100%; padding: 3px 10px; border-radius: 12px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 0.75rem; line-height: 1.35; text-align: center; overflow-wrap: anywhere; }
  .badge { position: absolute; left: 8px; bottom: 8px; padding: 1px 7px; border-radius: 6px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 0.68rem; font-weight: 640; letter-spacing: 0.04em; pointer-events: none; }
  .corner { position: absolute; top: 6px; right: 6px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: rgba(0, 0, 0, 0.55); }
  @media (prefers-reduced-motion: reduce) { .ring.spin::before { animation: none; } }
</style>
