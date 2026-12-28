<!-- What is about to be sent, with a caption. The pictures shown are the prepared ones, as the other side gets them. -->
<script lang="ts">
  import MIcon from "./MIcon.svelte";
  import { mt, fileSize } from "./medialang";
  import { onMobileData, type Prepared } from "./prepare";

  let { items, busy = false, onsend, onremove, onclose }: {
    items: Prepared[]; busy?: boolean; onsend: (caption: string) => void; onremove: (i: number) => void; onclose: () => void;
  } = $props();
  let caption = $state("");

  const urls = new Map<Blob, string>();
  const urlOf = (b: Blob) => urls.get(b) ?? (urls.set(b, URL.createObjectURL(b)), urls.get(b)!);
  $effect(() => () => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); });

  const total = $derived(items.reduce((n, i) => n + i.file.size, 0));
  const warn = $derived(onMobileData() && total > 20 * 1024 * 1024);

  function modal(node: HTMLDialogElement) {
    const opener = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => { node.close(); opener?.focus(); } };
  }
</script>

<dialog use:modal class="wrap" aria-label={mt("att.preview")} oncancel={(e) => { e.preventDefault(); onclose(); }}>
  <header>
    <button class="round" aria-label={mt("view.close")} onclick={onclose}><MIcon name="x" /></button>
    <span>{fileSize(total)}</span>
  </header>
  <div class="shots" class:one={items.length === 1}>
    {#each items as item, i (item.file)}
      <figure>
        {#if item.kind === "video"}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video src={urlOf(item.file)} controls playsinline preload="metadata"></video>
        {:else}<img src={urlOf(item.file)} alt={mt("media." + item.kind) + " " + (i + 1)} />{/if}
        {#if items.length > 1}<button class="round drop" aria-label={mt("att.remove") + " " + (i + 1)} onclick={() => onremove(i)}><MIcon name="x" /></button>{/if}
      </figure>
    {/each}
  </div>
  {#if busy}<p class="hint" role="status">{mt("att.preparing")}</p>
  {:else if warn}<p class="hint warn">{mt("att.mobile", { size: fileSize(total) })}</p>
  {:else}<p class="hint">{mt("att.direct")}</p>{/if}
  <form onsubmit={(e) => { e.preventDefault(); if (!busy && items.length) onsend(caption.trim()); }}>
    <input bind:value={caption} maxlength="500" placeholder={mt("att.caption")} aria-label={mt("att.caption")} enterkeyhint="send" />
    <button class="go" disabled={busy || !items.length} aria-label={mt("att.send")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4.5 15.5 20l-3.6-6.6L4 12ZM11.9 13.4 20 4.5" /></svg></button>
  </form>
</dialog>

<style>
  .wrap { position: fixed; inset: 0; width: 100%; height: 100dvh; max-width: none; max-height: none; margin: 0; border: 0; color: var(--ink); background: rgba(5, 6, 9, 0.96); display: flex; flex-direction: column; gap: 10px; padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
  header { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 0.85rem; }
  .round { width: 44px; height: 44px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--well-2); color: var(--ink); }
  .shots { flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 45%), 1fr)); grid-auto-rows: 160px; align-content: center; gap: 8px; }
  .shots.one { grid-template-columns: minmax(0, 1fr); grid-auto-rows: 100%; }
  figure { position: relative; min-width: 0; min-height: 0; display: grid; place-items: center; }
  img, video { width: 100%; height: 100%; object-fit: cover; border-radius: 16px; }
  .one img, .one video { object-fit: contain; }
  .drop { position: absolute; top: 6px; right: 6px; background: rgba(0, 0, 0, 0.65); }
  .hint { text-align: center; font-size: 0.8rem; color: var(--dim); }
  .hint.warn { color: #ffc062; }
  form { display: flex; gap: 8px; }
  input { flex: 1; min-width: 0; min-height: 48px; padding: 0 16px; border-radius: var(--r-full); background: var(--well); border: 1px solid var(--line-2); font-size: 16px; }
  .go { width: 48px; height: 48px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--accent); color: var(--accent-ink); }
  .go svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linejoin: round; stroke-linecap: round; }
</style>
