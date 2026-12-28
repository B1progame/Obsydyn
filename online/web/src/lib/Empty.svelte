<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  let { icon, text, children }: { icon: string; text: string; children?: Snippet } = $props();
</script>
<div class="empty"><span class="empty-ic"><Icon name={icon} /></span><p>{text}</p>{@render children?.()}</div>
