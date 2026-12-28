<!-- The round plus button of the composer and its small glass menu. On a phone "Camera" is the system's own
     camera (input capture); elsewhere the page asks for the webcam (Camera.svelte). -->
<script lang="ts">
  import { scale } from "svelte/transition";
  import { calm } from "../ui.svelte";
  import MIcon from "./MIcon.svelte";
  import { mt } from "./medialang";
  import { t } from "../i18n.svelte";
  import Icon from "../Icon.svelte";

  let { onfiles, oncamera, ongif, onfx, ongame }: { onfiles: (files: File[]) => void; oncamera: () => void; ongif: () => void; onfx?: () => void; ongame?: () => void } = $props();
  let open = $state(false);
  let root = $state<HTMLElement>();
  let library = $state<HTMLInputElement>();
  let capture = $state<HTMLInputElement>();
  const phone = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const ms = calm() ? 0 : 180;

  function picked(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length) onfiles(files);
  }
  function choose(what: "camera" | "library" | "gif" | "fx" | "game") {
    open = false;
    if (what === "fx") onfx!();
    else if (what === "game") ongame!();
    else if (what === "gif") ongif();
    else if (what === "library") library!.click();
    else if (phone) capture!.click();
    else oncamera();
  }
  const outside = (e: Event) => { if (open && !root?.contains(e.target as Node)) open = false; };
  const esc = (e: KeyboardEvent) => { if (open && e.key === "Escape") { open = false; root?.querySelector("button")?.focus(); } };
</script>

<svelte:window onpointerdown={outside} onkeydown={esc} />

<div class="attach" bind:this={root}>
  <!-- like the send button: pressing it keeps the focus, so a phone keeps its keyboard until something is chosen -->
  <button type="button" class="plus" class:on={open} aria-label={mt("att.open")} aria-haspopup="menu" aria-expanded={open}
    onpointerdown={(e) => e.preventDefault()} onclick={() => (open = !open)}><MIcon name="plus" /></button>
  {#if open}
    <div class="pop" role="menu" transition:scale={{ start: 0.8, duration: ms }}>
      <button type="button" role="menuitem" onclick={() => choose("camera")}><span><MIcon name="camera" /></span>{mt("att.camera")}</button>
      <button type="button" role="menuitem" onclick={() => choose("library")}><span><MIcon name="photos" /></span>{mt("att.library")}</button>
      <button type="button" role="menuitem" onclick={() => choose("gif")}><span><MIcon name="gif" /></span>{mt("att.gif")}</button>
      {#if onfx}<button type="button" role="menuitem" onclick={() => choose("fx")}><span><MIcon name="spark" /></span>{mt("fx.open")}</button>{/if}
      {#if ongame}<button type="button" role="menuitem" class="sendgame" onclick={() => choose("game")}><span><Icon name="games" /></span>{t("play.send")}</button>{/if}
    </div>
  {/if}
  <input bind:this={library} type="file" accept="image/*,video/*" multiple hidden onchange={picked} />
  <input bind:this={capture} type="file" accept="image/*,video/*" capture="environment" hidden onchange={picked} />
</div>

<style>
  .attach { position: relative; flex: none; align-self: flex-end; }
  .plus { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; background: var(--well); border: 1px solid var(--line-2); color: var(--muted); transition: transform 0.35s var(--spring), color 0.2s var(--ease); }
  .plus.on { transform: rotate(45deg); color: var(--ink); }
  .pop { position: absolute; left: 0; bottom: calc(100% + 10px); z-index: 20; min-width: 216px; padding: 6px; transform-origin: bottom left; border-radius: 20px; background: rgba(36, 38, 48, 0.94); -webkit-backdrop-filter: blur(30px) saturate(1.6); backdrop-filter: blur(30px) saturate(1.6); border: 1px solid var(--line-2); box-shadow: var(--lift); }
  .pop button { display: flex; width: 100%; min-height: 48px; align-items: center; gap: 12px; padding: 0 10px; border-radius: 14px; text-align: left; white-space: nowrap; }
  .pop button:hover, .pop button:focus-visible { background: var(--well-2); outline-offset: -2px; }
  .pop span :global(svg) { width: 20px; height: 20px; }
  .pop span { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); }
  @media (prefers-reduced-motion: reduce) { .plus { transition: none; } }
</style>
