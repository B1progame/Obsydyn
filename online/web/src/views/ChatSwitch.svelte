<script lang="ts">
  import { segDrag } from "../lib/segdrag";
  // The top of the chats tab: chats or friends. Two plain links, so Back and old addresses work.
  import type { Snippet } from "svelte";
  import { app } from "../lib/state.svelte";
  import { t } from "../lib/i18n.svelte";

  let { on, children }: { on: "chats" | "friends"; children?: Snippet } = $props();
  const counts = $derived({ chats: Object.values(app.unread).reduce((a, b) => a + b, 0), friends: app.incoming.length });
</script>

<div class="chat-switch">
  <nav class="seg" use:segDrag aria-label={t("me.chatsViews")}>
    {#each ["chats", "friends"] as const as k}
      <a href={"#/" + k} class:on={on === k} aria-current={on === k ? "page" : undefined}>{t("nav." + k)}{#if counts[k]}<span class="count">{counts[k]}</span>{/if}</a>
    {/each}
  </nav>
  {@render children?.()}
</div>
