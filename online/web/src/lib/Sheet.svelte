<script lang="ts">
  import type { Snippet } from "svelte";
  import { fade, fly } from "svelte/transition";
  import Icon from "./Icon.svelte";
  import { t } from "./i18n.svelte";
  import { calm } from "./ui.svelte";

  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } = $props();
  const ms = calm() ? 0 : 260;

  /** native dialog: focus stays inside, Escape closes, focus returns on close */
  function modal(node: HTMLDialogElement) {
    // the dialog leaves the page with a fade, so the browser cannot put the focus back by itself
    const opener = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => { node.close(); if (opener?.isConnected) opener.focus(); } };
  }
</script>

<dialog use:modal class="sheet-wrap" aria-label={title} oncancel={(e) => { e.preventDefault(); onclose(); }}
  onclick={(e) => { if (e.target === e.currentTarget) onclose(); }} transition:fade={{ duration: ms }}>
  <div class="sheet" transition:fly={{ y: 28, duration: ms }}>
    <header><h2>{title}</h2><button class="icon-btn" aria-label={t("common.close")} onclick={onclose}><Icon name="x" /></button></header>
    {@render children()}
  </div>
</dialog>
