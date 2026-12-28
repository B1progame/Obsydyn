<!-- Full screen: pinch and double tap to zoom, swipe sideways between pictures, swipe down to close, share or
     save through the system. Only pictures and videos ever come here (their types were checked on arrival). -->
<script lang="ts">
  import { fade } from "svelte/transition";
  import { calm } from "../ui.svelte";
  import MIcon from "./MIcon.svelte";
  import { mt } from "./medialang";

  export interface View { url: string; kind: "photo" | "video" | "gif"; mime: string; blob: () => Promise<Blob> }
  let { views, start = 0, onclose }: { views: View[]; start?: number; onclose: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let i = $state(start);
  let zoom = $state(1), x = $state(0), y = $state(0);
  let dragging = $state(false);
  const v = $derived(views[i]);
  const ms = calm() ? 0 : 200;

  const pointers = new Map<number, { x: number; y: number }>();
  let from = { x: 0, y: 0, ox: 0, oy: 0, dist: 0, zoom: 1 };
  let lastTap = 0;
  const reset = () => { zoom = 1; x = 0; y = 0; };
  const go = (d: number) => { const n = Math.min(views.length - 1, Math.max(0, i + d)); if (n !== i) { i = n; reset(); } };
  const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  function down(e: PointerEvent) {
    if (v.kind === "video") return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    from = { x: e.clientX, y: e.clientY, ox: x, oy: y, dist: pointers.size === 2 ? spread() : 0, zoom };
  }
  function move(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && from.dist) { zoom = Math.min(5, Math.max(1, (from.zoom * spread()) / from.dist)); return; }
    x = from.ox + e.clientX - from.x;
    y = from.oy + e.clientY - from.y;
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) { const [p] = [...pointers.values()]; from = { x: p.x, y: p.y, ox: x, oy: y, dist: 0, zoom }; return; }
    dragging = false;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.hypot(dx, dy) < 8 && !from.dist) {
      if (Date.now() - lastTap < 300) { if (zoom > 1) reset(); else zoom = 2.5; lastTap = 0; }
      else lastTap = Date.now();
    }
    if (zoom > 1.02) return;
    if (dy > 110 && Math.abs(dy) > Math.abs(dx)) return onclose();
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    reset();
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "ArrowRight") go(1);
    else if (e.key === "+" || e.key === "-") zoom = Math.min(5, Math.max(1, zoom * (e.key === "+" ? 1.5 : 1 / 1.5)));
  }
  async function share() {
    const blob = await v.blob();
    const ext = v.mime.split("/")[1].replace("jpeg", "jpg").replace("quicktime", "mov");
    // the name says nothing about the sender or the file it came from
    const name = `obsydyn-${new Date().toISOString().slice(0, 10)}-${i + 1}.${ext}`;
    const file = new File([blob], name, { type: v.mime });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return; }
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  function modal(node: HTMLDialogElement) {
    const opener = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => { node.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }); } };
  }
</script>

<dialog use:modal class="viewer" aria-label={mt("media." + v.kind)} oncancel={(e) => { e.preventDefault(); onclose(); }} onkeydown={keys} transition:fade={{ duration: ms }}
  style:background="rgba(0, 0, 0, {zoom > 1 ? 1 : Math.max(0.35, 1 - Math.max(0, y) / 400)})">
  <header>
    <button class="round" aria-label={mt("view.close")} onclick={onclose}><MIcon name="x" /></button>
    {#if views.length > 1}<span aria-live="polite">{mt("view.count", { i: i + 1, n: views.length })}</span>{/if}
    <button class="round" aria-label={mt("view.share")} onclick={share}><MIcon name="share" /></button>
  </header>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="vstage" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    {#key v.url}
      {#if v.kind === "video"}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={v.url} controls autoplay playsinline></video>
      {:else}
        <img src={v.url} alt={mt("media." + v.kind)} draggable="false" class:live={dragging} style:transform="translate({x}px, {y}px) scale({zoom})" />
      {/if}
    {/key}
  </div>
  {#if views.length > 1}
    <nav>
      <button class="round" aria-label={mt("view.prev")} disabled={i === 0} onclick={() => go(-1)}><MIcon name="back" /></button>
      <button class="round" aria-label={mt("view.next")} disabled={i === views.length - 1} onclick={() => go(1)}><MIcon name="next" /></button>
    </nav>
  {/if}
</dialog>

<style>
  .viewer { position: fixed; inset: 0; width: 100%; height: 100dvh; max-width: none; max-height: none; margin: 0; border: 0; padding: 0; color: #fff; display: flex; flex-direction: column; }
  .viewer::backdrop { background: transparent; }
  header, nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) 8px max(12px, env(safe-area-inset-left)); font-variant-numeric: tabular-nums; }
  nav { padding-top: 8px; padding-bottom: max(10px, env(safe-area-inset-bottom)); justify-content: center; gap: 32px; }
  .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.12); }
  .vstage { flex: 1; min-height: 0; display: grid; place-items: center; grid-template: minmax(0, 1fr) / minmax(0, 1fr); touch-action: none; overflow: hidden; }
  img, video { max-width: 100%; max-height: 100%; min-width: 0; min-height: 0; }
  video { touch-action: auto; }
  img { transition: transform 0.25s var(--ease); user-select: none; -webkit-user-select: none; }
  img.live { transition: none; }
  @media (prefers-reduced-motion: reduce) { img { transition: none; } }
</style>
