<!-- The card under a message that leads into a game: picture, name, one line, one button. A mini game and a
     game on the own PC look the same. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "../Icon.svelte";
  import { t } from "../i18n.svelte";
  let { picture, name, line, label, href, onplay, onremove, removeLabel = "", busy = false }:
    { picture: Snippet; name: string; line: string; label?: string; href?: string; onplay?: (e: Event) => void; onremove?: () => void; removeLabel?: string; busy?: boolean } = $props();
  const action = $derived(label ?? t("dare.play"));
</script>

{#snippet inside()}{@render picture()}<span class="words"><b>{name}</b><span>{line}</span></span>{/snippet}

{#if onremove}
  <span class="dare waiting">{@render inside()}<button type="button" class="off" onclick={onremove} aria-label={removeLabel}><Icon name="x" /></button></span>
{:else if href}
  <a class="dare" {href} onclick={onplay}>{@render inside()}<span class="go">{action}</span></a>
{:else}
  <button type="button" class="dare" onclick={onplay} disabled={busy} aria-busy={busy}>{@render inside()}<span class="go">{action}</span></button>
{/if}

<style>
  .dare { display: flex; align-items: center; gap: 12px; width: min(280px, 100%); box-sizing: border-box; margin-top: 8px; padding: 7px; padding-right: 10px; border: 0; font: inherit; border-radius: 16px; background: rgba(8, 9, 24, 0.42); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12); color: #fff; text-decoration: none; white-space: normal; text-align: left; }
  .dare :global(.art) { width: 52px; height: 52px; border-radius: 11px; object-fit: cover; flex: none; }
  .words { display: grid; gap: 1px; min-width: 0; flex: 1; font-size: 13px; line-height: 1.3; }
  .words b { font-size: 15px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .words span { opacity: 0.75; }
  .go { flex: none; padding: 7px 12px; border-radius: 999px; background: #fff; color: #14152b; font-size: 14px; font-weight: 600; }
  a.dare:hover, button.dare:hover { background: rgba(8, 9, 24, 0.58); }
  a.dare:focus-visible, button.dare:focus-visible, .off:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  button.dare { cursor: pointer; }
  button.dare:disabled .go { opacity: 0.6; }
  .waiting { width: min(340px, calc(100% - 24px)); margin: 0 12px 8px; }
  .off { flex: none; width: 44px; height: 44px; margin: -4px -6px -4px 0; border: 0; border-radius: 50%; background: none; color: inherit; display: grid; place-items: center; cursor: pointer; }
</style>
