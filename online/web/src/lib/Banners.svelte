<script lang="ts">
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import { banners, clearBanners, dismissBanner, type NoteKind, type Shown } from "./banner.svelte";
  import { call } from "./call.svelte";
  import { t } from "./i18n.svelte";
  import { calm } from "./ui.svelte";
  import { goHash, hashNow, route } from "./route.svelte";

  const BADGE: Record<NoteKind, string> = { msg: "chat", missed: "phone", party: "party", friend: "users", plan: "clock", device: "pc", request: "key" };

  let now = $state(Date.now());
  /** the stack fanned out */
  let open = $state(false);
  let held = $state(false);
  const list = $derived(banners.list);
  const stacked = $derived(list.length > 1 && !open);
  $effect(() => { if (list.length < 2) open = false; if (!list.length) held = false; });

  onMount(() => {
    let last = Date.now();
    const id = setInterval(() => {
      const step = Date.now() - last;
      last = Date.now();
      now = last;
      // nobody can see them: the page is away, or the call screen lies over everything
      if (held || open || document.visibilityState !== "visible" || (call.phase !== "idle" && !call.mini)) return;
      for (const x of banners.list) x.left -= step;
      if (banners.list.some((x) => x.left <= 0)) banners.list = banners.list.filter((x) => x.left > 0);
    }, 250);
    return () => { clearInterval(id); clearBanners(); };
  });
  // the place a banner leads to was reached some other way: it has nothing left to say
  $effect(() => {
    void route.name; void route.id;
    for (const x of banners.list) if (x.href === hashNow()) dismissBanner(x.key);
  });
  // toasts make room
  $effect(() => { document.documentElement.classList.toggle("has-banner", list.length > 0); });

  const ago = (at: number) => (now - at < 60_000 ? t("banner.now") : t("banner.ago", { n: Math.floor((now - at) / 60_000) }));

  // ---- one finger or one mouse: up (or sideways) throws it away, anything less springs back ----
  let drag = $state({ key: "", x: 0, y: 0 });
  let from = { x: 0, y: 0, at: 0 };
  let moved = false;
  let leaving = $state({ x: 0, y: -90 });

  function down(e: PointerEvent, x: Shown) {
    if (e.button !== 0 || (e.target as Element).closest(".note-x")) return;
    from = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    moved = false;
    held = true;
    drag = { key: x.key, x: 0, y: 0 };
  }
  function move(e: PointerEvent) {
    if (!drag.key) return;
    let dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (!moved && Math.hypot(dx, dy) <= 6) return;
    // only a real drag is captured: a capture taken at once would swallow the click of the button inside
    if (!moved) (e.currentTarget as Element).setPointerCapture(e.pointerId);
    moved = true;
    if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0;
    drag = { key: drag.key, x: dx, y: dy > 0 ? dy * 0.18 : dy };
  }
  function up(e: PointerEvent) {
    if (!drag.key) return;
    const fast = e.timeStamp - from.at < 250;
    const { key, x, y } = drag;
    drag = { key: "", x: 0, y: 0 };
    if (e.pointerType !== "mouse") held = false;
    if (y < -32 || (fast && y < -14)) throwAway(key, 0, -130);
    else if (Math.abs(x) > 90 || (fast && Math.abs(x) > 40)) throwAway(key, Math.sign(x) * 420, 0);
  }
  function cancel() { drag = { key: "", x: 0, y: 0 }; held = false; }
  function throwAway(key: string, x: number, y: number) {
    leaving = { x, y };
    dismissBanner(key);
    setTimeout(() => (leaving = { x: 0, y: -90 }));
  }

  function tap(x: Shown, touch: boolean) {
    if (moved) { moved = false; return; }
    // on a finger the stack opens first, so that what lies underneath can be read
    if (stacked && touch) { open = true; return; }
    dismissBanner(x.key);
    if (x.href) goHash(x.href.slice(1));
  }
  let pointer = "mouse";
</script>

<svelte:window onpointerdown={(e) => { if (open && !(e.target as Element).closest?.(".notes")) { open = false; held = false; } }} />

<div class="notes" class:open role="status" aria-live="polite" aria-label={t("banner.region")}
  onpointerenter={(e) => { if (e.pointerType === "mouse") { held = true; open = true; } }}
  onpointerleave={(e) => { if (e.pointerType === "mouse") { held = false; open = false; } }}
  onfocusin={(e) => { if ((e.target as Element).matches(":focus-visible")) { held = true; open = true; } }}
  onfocusout={(e) => { if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) { held = false; open = false; } }}>
  {#each list as x, i (x.key)}
    <div class="slot" style="--i:{i}" class:under={stacked && i > 0} inert={stacked && i > 0}>
      <div class="note" class:dragging={drag.key === x.key} role={x.kind === "missed" || x.kind === "device" ? "alert" : undefined}
        style:transform={drag.key === x.key ? `translate(${drag.x}px, ${drag.y}px)` : undefined}
        in:fly={{ y: -90, duration: calm() ? 0 : 420, opacity: 0 }} out:fly={{ x: leaving.x, y: leaving.y, duration: calm() ? 0 : 260 }}
        onpointerdown={(e) => { pointer = e.pointerType; down(e, x); }} onpointermove={move} onpointerup={up} onpointercancel={cancel}>
        <button type="button" class="note-body" onclick={() => tap(x, pointer !== "mouse")}>
          <span class="note-face">
            <Avatar name={x.title} id={x.who} group={x.group} size={42} />
            <span class="note-badge {x.kind}"><Icon name={BADGE[x.kind]} /></span>
          </span>
          <span class="note-text">
            <span class="note-top"><strong>{x.title}</strong><time>{ago(x.at)}</time></span>
            <span class="note-line">{x.line}</span>
          </span>
        </button>
        <button type="button" class="note-x" aria-label={t("banner.close", { name: x.title })} onclick={() => throwAway(x.key, 0, -130)}><Icon name="x" /></button>
      </div>
    </div>
  {/each}
  {#if stacked}<span class="more" aria-hidden="true">+{list.length - 1}</span>{/if}
</div>

<style>
  .notes { position: fixed; z-index: 41; top: calc(8px + env(safe-area-inset-top)); left: 50%; width: min(400px, 100% - 16px); translate: -50% 0; pointer-events: none; }
  .slot { position: absolute; left: 0; right: 0; top: 0; z-index: calc(10 - var(--i)); transform-origin: 50% 100%;
    transform: translateY(calc(var(--i) * 9px)) scale(calc(1 - var(--i) * 0.05)); transition: transform 0.45s var(--spring), opacity 0.25s; }
  .open .slot { transform: translateY(calc(var(--i) * 76px)); }
  .slot.under { opacity: 0.75; }
  .slot.under .note-body, .slot.under .note-x { visibility: hidden; }
  .note { position: relative; height: 70px; border-radius: 24px; pointer-events: auto; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    background: linear-gradient(158deg, rgba(62, 66, 84, 0.78), rgba(24, 26, 36, 0.8)); box-shadow: var(--shine), var(--lift);
    backdrop-filter: blur(30px) saturate(1.8); -webkit-backdrop-filter: blur(30px) saturate(1.8); transition: transform 0.4s var(--spring); }
  .note::before { content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none; background: var(--edge);
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); mask-composite: exclude; }
  .note.dragging { transition: none; }
  .note-body { display: flex; align-items: center; gap: 13px; width: 100%; height: 100%; padding: 0 16px 0 14px; border-radius: inherit; text-align: left; }
  .note-face { position: relative; flex: none; display: inline-grid; }
  .note-badge { position: absolute; right: -4px; bottom: -3px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 7px; background: var(--accent); color: var(--accent-ink); box-shadow: 0 0 0 2px #24262f; }
  .note-badge.missed { background: var(--bad-fill); color: var(--bad-ink); }
  .note-badge :global(.ic) { width: 13px; height: 13px; stroke-width: 2; }
  .note-text { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; flex: 1; min-width: 0; }
  .note-top { display: flex; align-items: baseline; gap: 8px; }
  .note-top strong { flex: 1; min-width: 0; font-weight: 640; font-size: 0.95rem; }
  .note-top time { flex: none; font-size: 0.75rem; color: var(--dim); }
  .note-top strong, .note-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .note-line { font-size: 0.9rem; color: var(--muted); }
  .note-x { position: absolute; top: -6px; left: -6px; display: grid; place-items: center; width: 26px; height: 26px; border-radius: var(--r-full); background: var(--panel-3); border: 1px solid var(--line-2); opacity: 0; transition: opacity 0.2s; }
  .note-x :global(.ic) { width: 13px; height: 13px; }
  .note-x:focus-visible { opacity: 1; }
  @media (hover: hover) { .note:hover .note-x { opacity: 1; } }
  /* a finger swipes; the cross stays for the keyboard and for screen readers */
  @media (hover: none) { .note-x:not(:focus-visible) { pointer-events: none; } }
  .more { position: absolute; right: 18px; top: 72px; font-size: 0.72rem; font-weight: 600; padding: 2px 8px; border-radius: var(--r-full); background: var(--panel-3); border: 1px solid var(--line-2); translate: 0 4px; }
  @media (prefers-reduced-motion: reduce) { .slot, .note { transition: none; } }
  :global(.has-banner .toasts) { top: calc(104px + env(safe-area-inset-top)); }
</style>
