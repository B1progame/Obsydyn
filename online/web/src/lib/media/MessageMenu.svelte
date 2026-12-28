<!-- The menu of one message, in the manner of an iPhone: the rest dims, a glass list opens next to the bubble.
     Opened by long press, right click or the keyboard (see press.ts). -->
<script lang="ts" module>
  export { REACTIONS, type Reaction } from "./payload";
</script>

<script lang="ts">
  import { REACTIONS, type Reaction } from "./payload";
  import { fade, scale } from "svelte/transition";
  import { calm } from "../ui.svelte";
  import MIcon from "./MIcon.svelte";
  import { mt } from "./medialang";

  let { anchor, mine, canCopy, canDeleteAll, chosen, oncopy, onreact, onsave, ondeleteme, ondeleteall, onclose }: {
    anchor: DOMRect; mine: boolean; canCopy: boolean; canDeleteAll: boolean; chosen?: Reaction;
    oncopy?: () => void; onreact?: (r: Reaction) => void; onsave?: () => void;
    ondeleteme: () => void; ondeleteall?: () => void; onclose: () => void;
  } = $props();

  const ms = calm() ? 0 : 180;
  let box = $state<HTMLElement>();
  let top = $state(0), left = $state(0);

  function modal(node: HTMLDialogElement) {
    const opener = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => { node.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }); } };
  }
  $effect(() => {
    if (!box) return;
    // offsetWidth: the size without the opening animation
    const w = box.offsetWidth, h = box.offsetHeight, vw = document.documentElement.clientWidth, vh = window.visualViewport?.height ?? window.innerHeight;
    left = Math.max(10, Math.min(vw - w - 10, mine ? anchor.right - w : anchor.left));
    const want = anchor.bottom + 8 + h <= vh - 10 ? anchor.bottom + 8 : anchor.top - 8 - h;
    top = Math.max(10, Math.min(vh - h - 10, want));
    box.querySelector<HTMLButtonElement>("[role^=menuitem]")?.focus({ preventScroll: true });
  });
  function keys(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...box!.querySelectorAll<HTMLButtonElement>("[role^=menuitem]")];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
  }
  // first the action, then close: closing takes away what the handlers read
  const run = (f?: () => void) => { f?.(); onclose(); };
</script>

<dialog use:modal class="wrap" aria-label={mt("msg.menu")} oncancel={(e) => { e.preventDefault(); onclose(); }}
  onclick={(e) => { if (e.target === e.currentTarget) onclose(); }} oncontextmenu={(e) => e.preventDefault()} transition:fade={{ duration: ms }}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="menu" bind:this={box} style:top="{top}px" style:left="{left}px" style:transform-origin={mine ? "top right" : "top left"} role="menu" tabindex="-1" onkeydown={keys} transition:scale={{ start: 0.86, duration: ms }}>
    {#if onreact}
      <div class="react" role="group" aria-label={mt("msg.react")}>
        {#each REACTIONS as r (r)}<button role="menuitemradio" class:on={chosen === r} aria-checked={chosen === r} aria-label={mt("msg.react." + r)} onclick={() => run(() => onreact(r))}><MIcon name={r} /></button>{/each}
      </div>
    {/if}
    {#if canCopy}<button role="menuitem" class="item" onclick={() => run(oncopy)}>{mt("msg.copy")}<MIcon name="copy" /></button>{/if}
    {#if onsave}<button role="menuitem" class="item" onclick={() => run(onsave)}>{mt("msg.save")}<MIcon name="down" /></button>{/if}
    <button role="menuitem" class="item bad" onclick={() => run(ondeleteme)}>{mt("msg.delMe")}<MIcon name="trash" /></button>
    {#if canDeleteAll}
      <button role="menuitem" class="item bad" onclick={() => run(ondeleteall)}>{mt("msg.delAll")}<MIcon name="broom" /></button>
      <p class="note">{mt("msg.delNote")}</p>
    {/if}
  </div>
</dialog>

<style>
  .wrap { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; color: var(--ink); background: rgba(0, 0, 0, 0.5); }
  .wrap::backdrop { background: transparent; }
  .menu { position: fixed; width: min(276px, calc(100vw - 20px)); max-height: calc(100% - 20px); overflow: auto; border-radius: 18px; background: rgba(36, 38, 48, 0.92); -webkit-backdrop-filter: blur(30px) saturate(1.6); backdrop-filter: blur(30px) saturate(1.6); border: 1px solid var(--line-2); box-shadow: var(--lift); }
  .menu:focus { outline: none; }
  .react { display: flex; justify-content: space-between; padding: 6px 4px; border-bottom: 1px solid var(--line); }
  .react button { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; }
  .react button.on { background: var(--accent); color: var(--accent-ink); }
  .item { display: flex; width: 100%; min-height: 46px; align-items: center; justify-content: space-between; gap: 12px; padding: 0 16px; text-align: left; }
  .item + .item { border-top: 1px solid var(--line); }
  .item.bad { color: var(--bad); }
  button:hover, button:focus-visible { background: var(--well-2); }
  button:focus-visible { outline-offset: -2px; }
  .note { padding: 8px 16px 12px; font-size: 0.75rem; line-height: 1.4; color: var(--dim); border-top: 1px solid var(--line); }
</style>
